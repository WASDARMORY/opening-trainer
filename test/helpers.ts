import { gameFromPgn } from '../src/core/pgn'
import type { Game } from '../src/core/types'

export const DAY = 86_400_000
export const NOW = Date.UTC(2026, 11, 31)

let n = 0
export function game(moves: string, o: { color?: 'w' | 'b'; daysAgo?: number; result?: string } = {}): Game {
  const white = (o.color ?? 'w') === 'w'
  const g = gameFromPgn(
    `[Event "Live Chess"]\n[White "${white ? 'me' : 'them'}"]\n[Black "${white ? 'them' : 'me'}"]\n` +
      `[Result "${o.result ?? '1-0'}"]\n[TimeControl "600"]\n\n${moves} ${o.result ?? '1-0'}`,
    'Me',
    { id: `g${n++}`, endTime: NOW - (o.daysAgo ?? 0) * DAY },
  )
  if (!g) throw new Error('bad test game: ' + moves)
  return g
}

/** Marks a game as checked, with an optional mistake at a ply. */
export function checked(g: Game, ply?: number, loss = 10): Game {
  const mistake = ply === undefined ? null : {
    ply, loss, key: g.keys[ply], uci: g.ucis[ply], san: g.sans[ply], kind: 'mistake' as const, punish: [],
  }
  return { ...g, analysis: { sig: 't', mistake } }
}
