import type { Item } from './model'
import { familyOf } from './position'
import type { Color, Entry, Game } from './types'

const DAY = 86_400_000
const MAX_BUCKETS = 12

/** Moves you got through before the first mistake, up to the length checked. */
export function cleanMoves(g: Game, openingMoves: number): number {
  const mistake = g.analysis?.mistake
  if (mistake) return Math.floor(mistake.ply / 2)
  return Math.min(openingMoves, Math.floor((g.ucis.length + (g.color === 'w' ? 1 : 0)) / 2))
}

export interface Summary {
  games: number
  /** Share of games with an opening mistake, 0-1. */
  mistakeRate: number
  cleanMoves: number
}

export function summarize(games: Game[], openingMoves: number): Summary {
  const n = games.length || 1
  return {
    games: games.length,
    mistakeRate: games.filter((g) => g.analysis?.mistake).length / n,
    cleanMoves: games.reduce((sum, g) => sum + cleanMoves(g, openingMoves), 0) / n,
  }
}

/** A handful of games either way is luck, so only a clear change counts as one. */
const CLEAR = 0.15
const ENOUGH = 20

export type Trend = 'better' | 'worse' | 'same'

/** Whether mistakes are getting rarer, or null without enough games to say. */
export function trend(recent: Summary, before: Summary): Trend | null {
  if (recent.games < ENOUGH || before.games < ENOUGH) return null
  const change = recent.mistakeRate - before.mistakeRate
  return change <= -CLEAR ? 'better' : change >= CLEAR ? 'worse' : 'same'
}

export interface Period extends Summary {
  start: number
  label: string
  /** Shorter label for the chart. */
  tick: string
}

/** Groups games by week, or by month once they span more than about three months. */
export function periods(games: Game[], openingMoves: number): { by: 'week' | 'month'; list: Period[] } {
  if (!games.length) return { by: 'week', list: [] }
  const times = games.map((g) => g.endTime)
  const by = Math.max(...times) - Math.min(...times) > (MAX_BUCKETS * 7 + 7) * DAY ? 'month' : 'week'
  const startOf = (t: number) => {
    const d = new Date(t)
    d.setHours(0, 0, 0, 0)
    if (by === 'month') d.setDate(1)
    else d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
    return d.getTime()
  }
  const groups = new Map<number, Game[]>()
  for (const g of games) {
    const s = startOf(g.endTime)
    groups.set(s, [...(groups.get(s) ?? []), g])
  }
  const list = [...groups]
    .sort((a, b) => a[0] - b[0])
    .slice(-MAX_BUCKETS)
    .map(([start, inside]) => ({
      start,
      label: new Date(start).toLocaleDateString(undefined, by === 'month' ? { month: 'long', year: 'numeric' } : { month: 'short', day: 'numeric' }),
      tick: new Date(start).toLocaleDateString(undefined, { month: 'short', day: by === 'week' ? 'numeric' : undefined }),
      ...summarize(inside, openingMoves),
    }))
  return { by, list }
}

/** How positions you had drilled went when they next came up in real games. */
export function studied(entries: Iterable<Entry>) {
  let right = 0
  let wrong = 0
  for (const e of entries) {
    const drilled = Math.min(...e.history.filter((h) => h.from === 'drill').map((h) => h.at))
    for (const h of e.history) {
      if (h.from !== 'game' || h.at < drilled) continue
      if (h.ok) right++
      else wrong++
    }
  }
  return { right, wrong }
}

export interface OpeningRow extends Summary {
  family: string
  color: Color
  /** Points per game: a win is 1, a draw one half. */
  score: number
}

export function byOpening(games: Game[], openingMoves: number): OpeningRow[] {
  const groups = new Map<string, Game[]>()
  for (const g of games) {
    const id = `${g.color}|${familyOf(g.opening)}`
    groups.set(id, [...(groups.get(id) ?? []), g])
  }
  return [...groups]
    .map(([id, list]) => ({
      color: id[0] as Color,
      family: id.slice(2),
      score: list.reduce((n, g) => n + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0) / list.length,
      ...summarize(list, openingMoves),
    }))
    .sort((a, b) => b.games - a.games)
}

/** The opening where mistakes you haven't learned yet have come up in the most games. */
export function workOn(items: Item[], rows: OpeningRow[]): OpeningRow | undefined {
  const games = new Map<string, number>()
  for (const { entry, correction, status } of items) {
    if (status === 'known') continue
    for (const g of correction.mistakes.flatMap((m) => m.games)) {
      const id = `${entry.color}|${familyOf(g.opening)}`
      games.set(id, (games.get(id) ?? 0) + 1)
    }
  }
  const count = (r: OpeningRow) => games.get(`${r.color}|${r.family}`) ?? 0
  return rows.filter(count).sort((a, b) => count(b) - count(a))[0]
}

export interface Session {
  games: Game[]
  withMistake: number
  /** Positions to fix, most recent first. */
  positions: { id: string; games: Game[]; repeat: boolean }[]
}

/** The mistakes from a set of recent games, one per position. */
export function sessionFor(games: Game[], entry: (id: string) => Entry | undefined): Session {
  const positions = new Map<string, Session['positions'][number]>()
  let withMistake = 0
  for (const g of games) {
    const m = g.analysis?.mistake
    if (!m) continue
    withMistake++
    const id = `${g.color}|${m.key}`
    // Drilled before this game, and still missed in it.
    const repeat = entry(id)?.history.some((h) => h.from === 'drill' && h.at < g.endTime) ?? false
    const seen = positions.get(id)
    if (seen) {
      seen.games.push(g)
      seen.repeat ||= repeat
    } else positions.set(id, { id, games: [g], repeat })
  }
  return { games, withMistake, positions: [...positions.values()] }
}
