import { Chess, type Color as Side, type PieceSymbol, type Square } from 'chess.js'
import { fenOf, keyOf, numbered } from './position'
import { deeds } from './purpose'
import type { Color } from './types'

/**
 * Explains a mistake using only facts that can be checked on the board: checkmate,
 * loose pieces, double attacks, material and castling. It never guesses at strategy.
 * With none of those to point at, it says what the better move does on the board.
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

/** Pieces each side has lost in the first `n` moves, with even trades removed. A knight for a bishop is even. */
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
  // At most one side still has knights or bishops of each kind, so name whichever went first.
  const minor = (list: PieceSymbol[]) => list.findLastIndex((p) => VALUE[p] === 3)
  while (minor(mine) >= 0 && minor(theirs) >= 0) {
    mine.splice(minor(mine), 1)
    theirs.splice(minor(theirs), 1)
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

/** Your material lead, in pawns. */
const lead = (key: string, me: Color) =>
  new Chess(fenOf(key)).board().flat().reduce((n, p) => n + (p ? VALUE[p.type] * (p.color === me ? 1 : -1) : 0), 0)

const queens = (key: string) => /q/i.test(key.split(' ')[0])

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
  const ahead = lead(key, color)
  let costly = false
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
      costly = lost.net <= -3
      const verb = ahead >= -lost.net ? 'given back' : 'lost'
      if (!known) say(`After ${at(lost.n - 1)}, you have ${verb} ${swap(lost.mine, lost.theirs)}.`, lost.n - 1)
    } else if (given && after < 45) {
      say(`Your opponent gives up ${swap(given.theirs, given.mine)}, and Stockfish still prefers their side.`, given.n)
    } else if (won && now.every((q) => q.net <= 0)) {
      facts.push(`${better[0].san} would have won ${ahead <= -won.net ? 'back ' : ''}${swap(won.theirs, won.mine)}.`)
    }
  }

  if (rights(key, color) && !castled(line, color)) {
    const lost = line.findIndex((s) => !rights(s.key, color))
    const keeps = better.length > 0 && (castled(better, color) || rights(better.at(-1)!.key, color))
    // Far down the line, or with the queens gone, it hardly matters.
    const matters = lost >= 0 && lost <= 4 && queens(line[lost].key) && !costly
    if (matters && keeps && mate < 0)
      say(lost ? `After ${at(lost)}, you can no longer castle.` : `${at(0)} gives up the right to castle.`, lost)
  }

  // Taken by something cheaper, and never made up for.
  if (!facts.length && reply?.captured && losses(line, line.length, color).net < 0) {
    const taker = new Chess(fenOf(line[0].key)).get(reply.uci.slice(0, 2) as Square)!.type
    const won = Math.max(0, ...[line[0], line[2]].map((s) => (s?.captured ? VALUE[s.captured] : 0)))
    if (VALUE[taker] < VALUE[reply.captured] && won < VALUE[reply.captured])
      say(`${at(1)} takes your ${NAME[reply.captured]} with a ${NAME[taker]}.`, 1)
  }

  // With nothing to point at, say what the better move does that yours doesn't.
  if (!facts.length && better.length) {
    const yours = deeds(key, bad[0]).does
    const does = deeds(key, good[0]).does.filter((d) => !yours.includes(d)).slice(0, 2)
    if (does.length) facts.push(`Instead, ${better[0].san} ${does.join(' and ')}.`)
  }

  // Every move mentioned above has to be in the line you can step through.
  const shown = Math.min(line.length, Math.max(6, used))
  return { facts: facts.slice(0, 3), line: line.slice(0, shown).map((s) => s.uci) }
}
