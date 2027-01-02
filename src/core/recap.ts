import type { Game } from './types'

/** Games of yours that went the same way, up to the same first mistake. Played once for all of them. */
export interface Recap {
  /** Newest first. */
  games: Game[]
  /** The move at which you went wrong. */
  ply: number
}

/** A game is done once you have got past its mistake. Finding another mistake in it brings it back. */
export const isDone = (g: Game) => !!g.analysis?.mistake && g.recapped === g.analysis.mistake.key

/**
 * Your games still to play through, newest first, and how many are done. Those without a
 * mistake are left out, as you have already played them right.
 */
export function recapOf(games: Game[], counts: (game: Game) => boolean): { left: Recap[]; games: number; done: number } {
  const found = new Map<string, Recap>()
  let all = 0
  let done = 0
  for (const g of [...games].sort((a, b) => b.endTime - a.endTime)) {
    const mistake = g.analysis?.mistake
    if (!mistake || !counts(g)) continue
    all++
    if (isDone(g)) {
      done++
      continue
    }
    const way = `${g.color}|${g.sans.slice(0, mistake.ply).join(' ')}`
    const same = found.get(way)
    if (same) same.games.push(g)
    else found.set(way, { games: [g], ply: mistake.ply })
  }
  return { left: [...found.values()], games: all - done, done }
}
