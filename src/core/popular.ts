import { TOLERANCE } from './analyze'
import type { Color, PublicMove } from './types'

/** How a group of players fares with one move. Shares are 0-1. */
export interface Record {
  games: number
  /** Of the games that reached the position. */
  share: number
  /** Missing when there are too few games to mean anything, or results aren't known. */
  results?: { won: number; drew: number; lost: number }
}

export interface Crowd {
  games: number
  /** Points per game from here whatever the move, a win being 1 and a draw a half. */
  score?: number
  moves: Map<string, Record>
}

/** Fewer games than this say more about luck than about the move. */
export const ENOUGH = 30
/** A move this common has been tried and tested. */
const COMMON = 0.1

/** A number of games in a few characters: 940, 8.5k, 34k, 1.4M. Rounded down, so it never claims more. */
export function short(games: number): string {
  const [size, unit] = games >= 1e6 ? [1e6, 'M'] : games >= 1000 ? [1000, 'k'] : [1, '']
  const n = games / size
  return (unit && n < 10 ? Math.floor(n * 10) / 10 : Math.floor(n)) + unit
}

const points = (r: { won: number; drew: number }) => r.won + r.drew / 2

/** What a group of players does in a position, seen from the side to move. */
export function crowd(moves: PublicMove[], color: Color): Crowd {
  const games = moves.reduce((n, m) => n + m.games, 0)
  const out: Crowd = { games, moves: new Map() }
  let counted = 0
  let scored = 0
  for (const m of moves) {
    const record: Record = { games: m.games, share: games ? m.games / games : 0 }
    if (m.white !== undefined && m.black !== undefined && m.games) {
      const [won, lost] = color === 'w' ? [m.white, m.black] : [m.black, m.white]
      const results = { won: won / m.games, lost: lost / m.games, drew: (m.games - won - lost) / m.games }
      counted += m.games
      scored += points(results) * m.games
      if (m.games >= ENOUGH) record.results = results
    }
    out.moves.set(m.uci, record)
  }
  if (counted >= ENOUGH) out.score = scored / counted
  return out
}

/** Masters have shown a move they often play to be fine, so it may cost a little more. */
const TRUSTED = 3
/** A move this much worse by Stockfish is no longer a choice of style. */
const TOO_RISKY = 10
/** Scores this close to average, in points per game, are as likely down to who plays the move. */
const NOISE = 0.03
/** How far above average a move has to score to make up for costing something. */
const CLEAR = 0.02

/**
 * Good: sound, often played, and not clearly worse than average in practice. Risky: costs
 * something by Stockfish, but people who play it do clearly better than average, as with many
 * gambits. Either group will do if it plays the move often enough, as the two can disagree.
 */
export function pickOf(uci: string, loss: number | undefined, strong?: Crowd, masters?: Crowd): 'good' | 'risky' | null {
  if (loss === undefined || loss >= TOO_RISKY) return null
  /** How much better than average the move scores, if enough people play it. */
  const edge = (c?: Crowd) => {
    const r = c?.moves.get(uci)
    return r?.results && c!.score !== undefined && r.share >= COMMON ? points(r.results) - c!.score : -Infinity
  }
  const sound = loss < TOLERANCE
  if (edge(masters) >= -NOISE && loss < TRUSTED) return 'good'
  if (sound) return edge(strong) >= -NOISE ? 'good' : null
  return Math.max(edge(strong), edge(masters)) >= CLEAR ? 'risky' : null
}

export interface Candidate {
  uci: string
  san: string
  /** How many of your own games have it. */
  own: number
  set: boolean
}

interface Sources {
  set: { uci: string; san: string }[]
  own: { uci: string; san: string; games: number }[]
  /** Stockfish's best moves, best first. */
  engine: { uci: string; san: string }[]
  near?: PublicMove[]
  masters?: PublicMove[]
}

/** Moves to choose from: those you set or play, Stockfish's, and the popular ones. Most played first. */
export function candidates({ set, own, engine, near = [], masters = [] }: Sources, max = 8): Candidate[] {
  const share = (moves: PublicMove[]) => {
    const total = moves.reduce((n, m) => n + m.games, 0) || 1
    return new Map(moves.map((m) => [m.uci, m.games / total]))
  }
  const [level, top] = [share(near), share(masters)]
  const popular = [...near, ...masters]
    .map((m) => ({ ...m, most: Math.max(level.get(m.uci) ?? 0, top.get(m.uci) ?? 0) }))
    .filter((m) => m.most >= 0.01)
    .sort((a, b) => b.most - a.most)
  const mine = [...own].sort((a, b) => b.games - a.games)
  // The ones you would miss most come first, in case there isn't room for all.
  const all = new Map<string, string>()
  for (const m of [...set, ...engine.slice(0, 1), ...popular.slice(0, 3), ...mine.slice(0, 2), ...engine, ...popular, ...mine])
    if (all.size < max && !all.has(m.uci)) all.set(m.uci, m.san)
  const games = new Map(own.map((m) => [m.uci, m.games]))
  const best = (uci: string) => (engine.findIndex((m) => m.uci === uci) + 1 || 99)
  return [...all]
    .map(([uci, san]) => ({ uci, san, own: games.get(uci) ?? 0, set: set.some((m) => m.uci === uci) }))
    .sort((a, b) =>
      (level.get(b.uci) ?? 0) - (level.get(a.uci) ?? 0) || (top.get(b.uci) ?? 0) - (top.get(a.uci) ?? 0) || b.own - a.own || best(a.uci) - best(b.uci))
}
