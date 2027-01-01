import { Chess } from 'chess.js'
import { fenOf, play, toSan, turnOf } from './position'
import type { Analysis, EngineLine, Entry, Game, Mistake, MoveSource, PublicMove, Search, Settings } from './types'

/** Win probability (0-100) for the side to move, using Lichess's published curve. */
export function winPct(line: Pick<EngineLine, 'cp' | 'mate'>): number {
  if (line.mate !== undefined) return line.mate > 0 ? 100 : 0
  return 100 / (1 + Math.exp(-0.00368208 * (line.cp ?? 0)))
}

export interface WhiteScore {
  /** White's win probability, 0-100. */
  win: number
  text: string
}

/** A score as an eval bar shows it: from White's side, "+0.4" or "M3". */
export function whiteScore(key: string, line?: EngineLine): WhiteScore {
  const side = turnOf(key) === 'w' ? 1 : -1
  // The engine has nothing to say once the game is over.
  if (!line) return new Chess(fenOf(key)).isCheckmate() ? { win: side > 0 ? 0 : 100, text: '#' } : { win: 50, text: '0.0' }
  const win = side > 0 ? winPct(line) : 100 - winPct(line)
  if (line.mate !== undefined) return { win, text: `${line.mate * side < 0 ? '-' : ''}M${Math.abs(line.mate)}` }
  const pawns = ((line.cp ?? 0) * side) / 100
  const text = Math.abs(pawns).toFixed(1)
  return { win, text: text === '0.0' ? text : `${pawns > 0 ? '+' : '-'}${text}` }
}

export const analysisSig = (s: Settings) =>
  [s.threshold, s.openingMoves, s.quickDepth, s.deepDepth].join('/')

/**
 * Reuses a finished check for a shorter opening. Null when the game has to be checked
 * again, because other settings differ or it isn't known how early a slow drift showed.
 */
export function shorten(a: Analysis, s: Settings): Analysis | null {
  const sig = analysisSig(s)
  const [threshold, moves, quick, deep] = a.sig.split('/').map(Number)
  if (moves <= s.openingMoves || a.mistake?.kind === 'drift') return null
  if (analysisSig({ ...s, threshold, quickDepth: quick, deepDepth: deep }) !== sig) return null
  return { sig, mistake: a.mistake && a.mistake.ply < s.openingMoves * 2 ? a.mistake : null }
}

export interface Judgement {
  loss: number
  /** Your win probability after the move. */
  after: number
  best: EngineLine
  played: EngineLine
}

async function compare(search: Search, key: string, uci: string, depth: number, urgent: boolean) {
  const [best] = await search(key, { depth, urgent })
  if (!best) return null
  const played = best.uci === uci ? best : (await search(key, { depth, only: uci, urgent }))[0]
  if (!played) return null
  const after = winPct(played)
  return { loss: Math.max(0, winPct(best) - after), after, best, played }
}

/**
 * How much a move costs. A shallow look clears most moves; anything that might
 * be a mistake is looked at again, deeper, before it is believed.
 */
export async function judge(
  search: Search,
  key: string,
  uci: string,
  s: Settings,
  urgent = false,
): Promise<Judgement | null> {
  const quick = await compare(search, key, uci, s.quickDepth, urgent)
  if (!quick || quick.loss < s.threshold * 0.6) return quick
  return compare(search, key, uci, s.deepDepth, urgent)
}

/** Stockfish gave no answer, so nothing can be said about a move. */
export class NoAnswer extends Error {}

/** Finds the first genuine mistake among your opening moves. Throws NoAnswer if it can't tell. */
export async function findMistake(
  search: Search,
  game: Game,
  s: Settings,
  approved: (key: string, uci: string) => boolean = () => false,
): Promise<Mistake | null> {
  const first = game.color === 'w' ? 0 : 1
  const end = Math.min(game.ucis.length, s.openingMoves * 2)
  let total = 0
  let worst: { ply: number; j: Judgement } | null = null

  const report = (ply: number, j: Judgement, kind: Mistake['kind']): Mistake => ({
    ply,
    key: game.keys[ply],
    uci: game.ucis[ply],
    san: game.sans[ply],
    loss: j.loss,
    kind,
    punish: toSan(game.keys[ply], j.played.pv),
  })

  for (let ply = first; ply < end; ply += 2) {
    const uci = game.ucis[ply]
    if (approved(game.keys[ply], uci)) continue
    const j = await judge(search, game.keys[ply], uci, s)
    // Skipping the move would call it fine, which nobody has checked.
    if (!j) throw new NoAnswer()
    if (j.loss >= s.threshold) return report(ply, j, 'mistake')

    total += j.loss
    if (!worst || j.loss > worst.j.loss) worst = { ply, j }
    // Several small slips can add up to a bad position without any single mistake.
    if (total >= 2 * s.threshold && j.after < 50 - s.threshold && worst.j.loss >= s.threshold * 0.4) {
      return report(worst.ply, worst.j, 'drift')
    }
  }
  return null
}

/** Moves this close to the engine's best are treated as equally good. */
export const TOLERANCE = 2

export interface Choice {
  uci: string
  san: string
  source: MoveSource
  accepted: string[]
  line: string[]
}

/**
 * Picks the move to learn. Among moves about as good as the best, it prefers one
 * you already play, then the one strong players choose most, then the engine's.
 */
export async function chooseMove(
  search: Search,
  key: string,
  mine: Map<string, number>,
  strong: PublicMove[],
  s: Settings,
  avoid?: string,
): Promise<Choice | null> {
  const lines = await search(key, { depth: s.deepDepth, multipv: 4 })
  if (!lines.length) return null
  const best = winPct(lines[0])
  for (const uci of mine.keys()) {
    if (lines.some((l) => l.uci === uci)) continue
    const [line] = await search(key, { depth: s.deepDepth, only: uci })
    if (line) lines.push(line)
  }
  const good = lines.filter((l) => l.uci !== avoid && best - winPct(l) <= TOLERANCE)
  if (!good.length) return null

  const count = (l: EngineLine) => mine.get(l.uci) ?? 0
  const games = (l: EngineLine) => strong.find((m) => m.uci === l.uci)?.games ?? 0
  const top = (score: (l: EngineLine) => number) => good.reduce((a, b) => (score(b) > score(a) ? b : a))

  const habit = top(count)
  const popular = top(games)
  const [pick, source]: [EngineLine, MoveSource] = count(habit)
    ? [habit, 'played']
    : games(popular)
      ? [popular, 'popular']
      : [good[0], 'engine']

  const played = play(key, pick.uci)
  if (!played) return null
  return {
    uci: played.uci,
    san: played.san,
    source,
    accepted: good.map((l) => l.uci).filter((u) => u !== played.uci),
    line: toSan(key, pick.pv),
  }
}

export const isGood = (entry: Entry, uci: string) => entry.uci === uci || entry.accepted.includes(uci)
