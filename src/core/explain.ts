import { Chess, type Color as Side, type PieceSymbol, type Square } from 'chess.js'
import { fenOf, keyOf, numbered } from './position'
import type { Color } from './types'

/**
 * Explains a mistake using only facts that can be checked on the board: checkmate,
 * loose pieces, double attacks, material and castling. It never guesses at strategy,
 * and returns nothing when there is no such fact to point at.
 */

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }
const NAME: Record<PieceSymbol, string> = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
}
const COUNT = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']

interface Step {
  uci: string
  san: string
  key: string
  color: Side
  to: Square
  captured?: PieceSymbol
  promotion?: PieceSymbol
}

export function steps(key: string, ucis: string[]): Step[] {
  const chess = new Chess(fenOf(key))
  const out: Step[] = []
  for (const u of ucis) {
    try {
      const m = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })
      out.push({
        uci: m.lan, san: m.san, key: keyOf(chess.fen()), color: m.color, to: m.to,
        captured: m.captured, promotion: m.promotion,
      })
    } catch {
      break
    }
  }
  return out
}

/** Pieces each side has lost in the first `n` moves, with like-for-like trades removed. */
function losses(line: Step[], n: number, me: Color) {
  const mine: PieceSymbol[] = []
  const theirs: PieceSymbol[] = []
  for (const s of line.slice(0, n)) {
    if (!s.captured) continue
    const [gain, cancel] = s.color === me ? [theirs, mine] : [mine, theirs]
    const i = cancel.indexOf(s.captured)
    if (i >= 0) cancel.splice(i, 1)
    else gain.push(s.captured)
  }
  const worth = (list: PieceSymbol[]) => list.reduce((sum, p) => sum + VALUE[p], 0)
  return { mine, theirs, net: worth(theirs) - worth(mine) }
}

/**
 * Points where the captures are over: two quiet moves follow and no check is pending.
 * Counting pieces in the middle of an exchange would be misleading.
 */
function quiet(line: Step[], me: Color) {
  if (line.some((s) => s.promotion)) return []
  const out: (ReturnType<typeof losses> & { n: number })[] = []
  for (let n = 1; n + 2 <= line.length; n++) {
    if (line[n].captured || line[n + 1].captured || line[n - 1].san.endsWith('+')) continue
    // Name the capture that settled it, not a quiet move after it.
    let last = n
    while (last > 1 && !line[last - 1].captured) last--
    out.push({ ...losses(line, n, me), n: last })
  }
  return out
}

/**
 * The first quiet point that passes and still holds, within a pawn, at every later
 * one and at the end of the line. Material that comes straight back doesn't count.
 */
function lasting(line: Step[], me: Color, test: (net: number) => boolean) {
  const points = quiet(line, me)
  const end = losses(line, line.length, me).net
  return points.find(
    (p, i) =>
      test(p.net) && [...points.slice(i + 1).map((q) => q.net), end].every((n) => test(n) && Math.abs(n - p.net) <= 1),
  )
}

function list(pieces: PieceSymbol[]): string {
  const parts = (['q', 'r', 'b', 'n', 'p'] as const)
    .map((p) => [p, pieces.filter((x) => x === p).length] as const)
    .filter(([, n]) => n)
    .map(([p, n]) => `${COUNT[n]} ${NAME[p]}${n > 1 ? 's' : ''}`)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '')
}

const swap = (lost: PieceSymbol[], got: PieceSymbol[]) => list(lost) + (got.length ? ` for ${list(got)}` : '')

/** Pieces of yours that one enemy piece attacks and that can't simply shrug it off. */
function doubleAttack(step: Step, me: Color) {
  const chess = new Chess(fenOf(step.key))
  const attacker = chess.get(step.to)
  if (!attacker || attacker.type === 'k') return null
  // If you can just take the attacker, the double attack may mean nothing.
  if (chess.moves({ verbose: true }).some((m) => m.to === step.to)) return null
  const hit = chess
    .board()
    .flat()
    .filter((p) => p && p.color === me && chess.attackers(p.square, step.color).includes(step.to))
    .map((p) => p!)
    .filter(
      (p) =>
        p.type === 'k' ||
        VALUE[p.type] > VALUE[attacker.type] ||
        !chess.attackers(p.square, me).length,
    )
    .sort((a, b) => VALUE[b.type] - VALUE[a.type])
  // Two loose pawns are not worth a sentence.
  return hit.length > 1 && hit[0].type !== 'p' ? hit.slice(0, 3) : null
}

const rights = (key: string, me: Color) =>
  [...key.split(' ')[2]].some((c) => (me === 'w' ? 'KQ' : 'kq').includes(c))

const castled = (line: Step[], me: Color) => line.some((s) => s.color === me && s.san.startsWith('O-O'))

export interface Explanation {
  facts: string[]
  /** The line to show, in UCI, starting with the bad move. */
  line: string[]
}

export interface Lines {
  key: string
  ply: number
  color: Color
  /** Stockfish's line after the mistake, starting with it. */
  bad: string[]
  /** Its line after the move to learn. */
  good: string[]
  /** Your win probability after the mistake, 0-100. */
  after: number
  /** Moves until you are checkmated, if Stockfish has found a forced mate. */
  mateIn?: number
}

export function explain({ key, ply, color, bad, good, after, mateIn }: Lines): Explanation {
  const line = steps(key, bad.slice(0, 14))
  const better = steps(key, good.slice(0, 14))
  const facts: string[] = []
  let used = 0
  const at = (i: number) => numbered([line[i].san], ply + i)
  const say = (text: string, upTo: number) => {
    facts.push(text)
    used = Math.max(used, upTo + 1)
  }

  const mate = line.findIndex((s) => s.color !== color && s.san.endsWith('#'))
  if (mate >= 0) say(`${at(mate)} is checkmate.`, mate)
  else if (mateIn) say(`Stockfish has found a forced checkmate in ${mateIn}.`, 1)

  // A piece with no defender that the best reply simply takes. Trades don't count,
  // nor does anything you win straight back.
  const reply = line[1]
  let loose: PieceSymbol | null = null
  if (reply?.captured && !new Chess(fenOf(line[0].key)).attackers(reply.to, color).length) {
    const worth = VALUE[reply.captured]
    const traded = [line[0], line[2]].some((s) => s?.captured && VALUE[s.captured] >= worth)
    if (!traded) {
      loose = reply.captured
      say(`Your ${NAME[loose]} on ${reply.to} has no defender, and ${at(1)} takes it.`, 1)
    }
  }

  for (const i of [1, 3]) {
    const hit = line[i] && !line[i].san.endsWith('#') ? doubleAttack(line[i], color) : null
    if (!hit) continue
    const names = hit.map((p) => `your ${NAME[p.type]} on ${p.square}`)
    say(`${at(i)} attacks ${names.slice(0, -1).join(', ')} and ${names.at(-1)} at once.`, i)
    break
  }

  const now = quiet(line, color)
  const then = quiet(better, color)
  if (mate < 0 && now.length && then.length) {
    const worst = Math.min(...then.map((q) => q.net))
    const lost = lasting(line, color, (net) => net < 0 && net < worst)
    const won = lasting(better, color, (net) => net > 0)
    // For a sacrifice, count from after your move.
    const given = lasting(line.slice(1), color, (net) => net > 1)
    if (lost) {
      const known = loose && lost.mine.length === 1 && lost.mine[0] === loose && lost.n <= 2
      if (!known) say(`By ${at(lost.n - 1)}, you have lost ${swap(lost.mine, lost.theirs)}.`, lost.n - 1)
    } else if (given && after < 45) {
      say(`Your opponent gives up ${swap(given.theirs, given.mine)}, and Stockfish still prefers their side.`, given.n)
    } else if (won && now.every((q) => q.net <= 0)) {
      facts.push(`${better[0].san} would have won ${swap(won.theirs, won.mine)}.`)
    }
  }

  if (rights(key, color) && !castled(line, color)) {
    const lost = line.findIndex((s) => !rights(s.key, color))
    const keeps = better.length > 0 && (castled(better, color) || rights(better.at(-1)!.key, color))
    if (lost >= 0 && keeps && mate < 0) say(`After ${at(lost)}, you can no longer castle.`, lost)
  }

  // Every move mentioned above has to be in the line you can step through.
  const shown = Math.min(line.length, Math.max(6, used))
  return { facts: facts.slice(0, 3), line: line.slice(0, shown).map((s) => s.uci) }
}
