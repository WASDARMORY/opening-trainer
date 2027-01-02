import { entryId, familyOf, nameOpening, openingsAlong, play, START, turnOf } from './position'
import { statusOf, weakness, type Status } from './srs'
import type { Color, DrillSettings, Entry, Factors, Game, Mistake, PublicMove } from './types'

const HALF_LIFE = 90 * 86_400_000
/** Your own games count for as much as public ones once you've seen a position this often. */
export const PUBLIC_WEIGHT = 10
/** Smallest share a rare but costly position gets in a drill. */
const RARE_SHARE = 0.03

export interface MoveStat {
  uci: string
  san: string
  next: string
  games: number
  /** Same count with recent games weighing more. */
  recent: number
  /** Times this move was checked and found fine. */
  good: number
}

export interface Node {
  key: string
  ply: number
  moves: Map<string, MoveStat>
}

export interface Correction {
  key: string
  ply: number
  opening: string
  mistakes: { mistake: Mistake; games: Game[] }[]
}

/** Everything known from your games with one color. */
export interface Model {
  color: Color
  games: number
  nodes: Map<string, Node>
  corrections: Map<string, Correction>
}

export function buildModel(games: Game[], color: Color, now: number): Model {
  const mine = games.filter((g) => g.color === color)
  const model: Model = { color, games: mine.length, nodes: new Map(), corrections: new Map() }

  for (const g of mine) {
    const weight = 0.5 ** (Math.max(0, now - g.endTime) / HALF_LIFE)
    // Only moves inside the checked opening are known to be fine.
    const limit = 2 * (Number(g.analysis?.sig.split('/')[1]) || g.ucis.length)
    const checked = g.analysis ? (g.analysis.mistake?.ply ?? Math.min(g.ucis.length, limit)) : 0
    g.ucis.forEach((uci, ply) => {
      const key = g.keys[ply]
      let node = model.nodes.get(key)
      if (!node) model.nodes.set(key, (node = { key, ply, moves: new Map() }))
      let m = node.moves.get(uci)
      if (!m) {
        m = { uci, san: g.sans[ply], next: g.keys[ply + 1], games: 0, recent: 0, good: 0 }
        node.moves.set(uci, m)
      }
      m.games++
      m.recent += weight
      if (ply < checked) m.good++
    })

    const mistake = g.analysis?.mistake
    if (!mistake) continue
    let c = model.corrections.get(mistake.key)
    if (!c) {
      const { opening } = nameOpening(g.keys.slice(0, mistake.ply + 1))
      c = { key: mistake.key, ply: mistake.ply, opening, mistakes: [] }
      model.corrections.set(mistake.key, c)
    }
    const same = c.mistakes.find((x) => x.mistake.uci === mistake.uci)
    if (same) same.games.push(g)
    else c.mistakes.push({ mistake, games: [g] })
  }
  return model
}

export interface Odds {
  uci: string
  san: string
  next: string
  /** Chance of facing this move, 0-1. */
  chance: number
  ownGames: number
  ownShare: number | null
  publicShare: number | null
}

export type PublicLookup = (key: string) => PublicMove[] | undefined

export type Sources = Pick<DrillSettings, 'ownGames' | 'publicGames' | 'recent'>

/**
 * How likely each opponent reply is in one position. With both sources on, public
 * games fill in while your own data is thin and fade out as you play more.
 */
export function replyOdds(model: Model, key: string, pub: PublicLookup, s: Sources): Odds[] {
  const own = s.ownGames ? [...(model.nodes.get(key)?.moves.values() ?? [])] : []
  const open = s.publicGames ? (pub(key) ?? []) : []
  const size = (m: MoveStat) => (s.recent ? m.recent : m.games)
  const ownTotal = own.reduce((n, m) => n + size(m), 0)
  const openTotal = open.reduce((n, m) => n + m.games, 0)
  if (!ownTotal && !openTotal) return []

  const k = openTotal ? PUBLIC_WEIGHT : 0
  const out = new Map<string, Odds>()
  for (const m of own) {
    out.set(m.uci, {
      uci: m.uci, san: m.san, next: m.next,
      chance: size(m) / (ownTotal + k),
      ownGames: m.games, ownShare: size(m) / ownTotal, publicShare: openTotal ? 0 : null,
    })
  }
  for (const m of open) {
    const share = m.games / openTotal
    const chance = (k * share) / (ownTotal + k)
    const seen = out.get(m.uci)
    if (seen) {
      seen.chance += chance
      seen.publicShare = share
      continue
    }
    const next = play(key, m.uci)
    if (!next) continue
    out.set(m.uci, {
      uci: m.uci, san: m.san, next: next.key, chance,
      ownGames: 0, ownShare: ownTotal ? 0 : null, publicShare: share,
    })
  }
  return [...out.values()].sort((a, b) => b.chance - a.chance)
}

/**
 * How likely the opponent's replies are for choosing what to learn: from Lichess alone, so a few
 * games of yours can't tip them. Yours only stand in where there is nothing from Lichess.
 */
export function likelyReplies(model: Model, key: string, pub: PublicLookup, s: Sources): Odds[] {
  const open = replyOdds(model, key, pub, { ...s, ownGames: false, publicGames: true })
  return open.length ? open : replyOdds(model, key, pub, { ...s, ownGames: true, publicGames: false })
}

export type EntryLookup = (id: string) => Entry | undefined

/** The moves you'd play here: your recorded move, or else your own good habits. */
export function yourMoves(model: Model, key: string, entries: EntryLookup) {
  const entry = entries(entryId(model.color, key))
  if (entry) {
    const next = model.nodes.get(key)?.moves.get(entry.uci)?.next ?? play(key, entry.uci)?.key
    return next ? [{ uci: entry.uci, next, chance: 1 }] : []
  }
  const all = [...(model.nodes.get(key)?.moves.values() ?? [])]
  const good = all.filter((m) => m.good > 0)
  const pool = good.length ? good : all
  const total = pool.reduce((n, m) => n + m.recent, 0) || 1
  return pool.map((m) => ({ uci: m.uci, next: m.next, chance: m.recent / total }))
}

/**
 * Chance of reaching each position in a game, assuming you play your recorded
 * moves and opponents reply at their usual rates.
 */
export function reachChances(
  model: Model,
  entries: EntryLookup,
  pub: PublicLookup,
  s: Sources,
  maxPly = 30,
): Map<string, number> {
  const total = new Map<string, number>()
  let level = new Map([[START, 1]])
  for (let ply = 0; ply <= maxPly && level.size; ply++) {
    const next = new Map<string, number>()
    for (const [key, p] of level) {
      total.set(key, (total.get(key) ?? 0) + p)
      const moves =
        turnOf(key) === model.color ? yourMoves(model, key, entries) : replyOdds(model, key, pub, s)
      for (const m of moves) {
        const q = p * m.chance
        if (q > 1e-4) next.set(m.next, (next.get(m.next) ?? 0) + q)
      }
    }
    level = next
  }
  return total
}

export interface Item {
  entry: Entry
  correction: Correction
  model: Model
  /** Average cost of your mistakes here, in win-probability points. */
  cost: number
  /** Games in which you went wrong here. */
  times: number
  /** Share of your visits to this position in which you went wrong. */
  missRate: number
  reach: number
  status: Status
  priority: number
  /** For a move from a line you built, not a mistake: a way there, and the openings on the way. */
  saved?: { lead: string[]; openings: string[] }
}

const ALL: Factors = { frequency: true, cost: true, weakness: true }

/**
 * How poorly you know a position, 0-1: how often you miss it in real games, falling
 * as you get it right in reviews. One slip in ten visits is not a weak spot.
 */
export const unfamiliar = (i: Pick<Item, 'entry' | 'missRate'>) => i.missRate * weakness(i.entry.card)

/** Relative importance of a position. A factor that is switched off has no effect. */
export function priorityOf(i: Pick<Item, 'entry' | 'cost' | 'reach' | 'missRate'>, f: Factors = ALL): number {
  return (
    (f.frequency ? Math.max(i.reach, 0.001) : 1) *
    (f.cost ? Math.max(i.cost, 1) : 1) *
    (f.weakness ? unfamiliar(i) : 1)
  )
}

/** Your recorded corrections, most important first. Moves you chose yourself are never mistakes. */
export function listItems(model: Model, entries: EntryLookup, reach: Map<string, number>, chose: (key: string, uci: string) => boolean = () => false): Item[] {
  const items: Item[] = []
  for (const correction of model.corrections.values()) {
    const entry = entries(entryId(model.color, correction.key))
    if (!entry) continue
    const live = correction.mistakes.filter((m) => m.mistake.uci !== entry.uci && !chose(correction.key, m.mistake.uci))
    const times = live.reduce((n, m) => n + m.games.length, 0)
    if (!times) continue
    const cost = live.reduce((n, m) => n + m.mistake.loss * m.games.length, 0) / times
    const visits = [...(model.nodes.get(correction.key)?.moves.values() ?? [])].reduce((n, m) => n + m.games, 0)
    const base = {
      entry, correction: { ...correction, mistakes: live }, model, cost, times,
      missRate: times / Math.max(visits, times),
      reach: Math.min(1, reach.get(correction.key) ?? 0),
    }
    items.push({ ...base, status: statusOf(entry), priority: priorityOf(base) })
  }
  return items.sort((a, b) => b.priority - a.priority)
}

/**
 * The openings a mistake belongs to: the one it was made in, and those its games went
 * on to become. A slip on move 2 can be a King's Pawn Game and later an Italian Game.
 */
export const openingsOf = ({ correction }: Pick<Item, 'correction'>): string[] => [
  ...new Set([correction.opening, ...correction.mistakes.flatMap((m) => m.games.map((g) => g.opening))].map(familyOf)),
]

type Picks = Pick<DrillSettings, 'color' | 'openings'>

/** The openings picked to play with one color. None means all of them. */
export const pickedFor = (s: Pick<Picks, 'openings'>, color: Color) =>
  s.openings.filter((o) => o[0] === color).map((o) => o.slice(2))

/** The colors to practice: with openings picked for only one of them, just that one. */
export function colorsIn(s: Picks): Color[] {
  const colors: Color[] = s.color === 'both' ? ['w', 'b'] : [s.color]
  const picked = colors.filter((c) => pickedFor(s, c).length)
  return picked.length ? picked : colors
}

export const inScope = (i: Pick<Item, 'correction' | 'saved'> & { entry: Pick<Entry, 'color'> }, s: Picks) => {
  const picked = pickedFor(s, i.entry.color)
  return colorsIn(s).includes(i.entry.color) && (
    !picked.length || i.saved?.openings.some((o) => picked.includes(o)) || i.correction.mistakes.some((m) => m.games.some((g) => openingsAlong(g.keys).some((o) => picked.includes(o))))
  )
}

/** Your openings with one color, most played first. */
export function playedOpenings(games: Game[], color: Color): { family: string; games: number }[] {
  const count = new Map<string, number>()
  for (const g of games)
    if (g.color === color) for (const o of openingsAlong(g.keys)) count.set(o, (count.get(o) ?? 0) + 1)
  return [...count].map(([family, games]) => ({ family, games })).sort((a, b) => b.games - a.games)
}

/**
 * Keeps only the replies that led to the picked openings in your games. Once in one of
 * them, or when no reply leads there, all of them are kept.
 */
export function towards(odds: Odds[], path: string[], picked: string[], games: Game[]): Odds[] {
  const ours = (keys: string[]) => openingsAlong(keys).some((o) => picked.includes(o))
  if (!picked.length || ours(path)) return odds
  const known = new Set(games.filter((g) => ours(g.keys)).flatMap((g) => g.keys))
  const kept = odds.filter((o) => known.has(o.next))
  const total = kept.reduce((n, o) => n + o.chance, 0)
  return total ? kept.map((o) => ({ ...o, chance: o.chance / total })) : odds
}

/** Drill weight for each position, as shares that add up to 1. */
export function reviewWeights(items: Item[], s: DrillSettings, threshold: number): number[] {
  const raw = items.map((i) => priorityOf(i, s.review))
  const total = raw.reduce((a, b) => a + b, 0) || 1
  const shares = raw.map((w, n) =>
    s.keepRare && items[n].cost >= 2 * threshold ? Math.max(w / total, RARE_SHARE) : w / total,
  )
  const sum = shares.reduce((a, b) => a + b, 0) || 1
  return shares.map((w) => w / sum)
}

/**
 * Drill odds for opponent replies. With only "frequency" on this is exactly what
 * you face in real games; the other factors pull play towards your weak spots.
 */
export function lineOdds(odds: Odds[], items: Item[], model: Model, s: DrillSettings, threshold: number): Odds[] {
  const f = s.line
  const steer = f.cost || f.weakness
  const targets = new Map(items.map((i) => [i.correction.key, i]))
  const seen = new Map<string, number>()
  const pull = (key: string): number => {
    const known = seen.get(key)
    if (known !== undefined) return known
    seen.set(key, 0)
    const item = targets.get(key)
    let best = item
      ? (f.cost ? Math.min(item.cost / (4 * threshold), 1) : 1) * (f.weakness ? unfamiliar(item) : 1)
      : 0
    for (const m of model.nodes.get(key)?.moves.values() ?? []) best = Math.max(best, pull(m.next))
    seen.set(key, best)
    return best
  }
  const raw = odds.map((o) => (f.frequency ? o.chance : 1) * (steer ? 0.2 + 4 * pull(o.next) : 1))
  const total = raw.reduce((a, b) => a + b, 0) || 1
  const shares = raw.map((w, n) => {
    const costly = s.keepRare && (targets.get(odds[n].next)?.cost ?? 0) >= 2 * threshold
    return costly ? Math.max(w / total, RARE_SHARE) : w / total
  })
  const sum = shares.reduce((a, b) => a + b, 0) || 1
  return odds.map((o, n) => ({ ...o, chance: shares[n] / sum })).sort((a, b) => b.chance - a.chance)
}

/** Picks an index at random in proportion to its weight. */
export function pickWeighted(weights: number[], random = Math.random()): number {
  let left = random * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < weights.length; i++) {
    left -= weights[i]
    if (left < 0) return i
  }
  return weights.length - 1
}

/** How many positions you have drilled today and don't need to see again. */
export function doneToday(items: Item[], now: number): number {
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  return items.filter(({ entry: { card, history } }) => card.due > now && history.some((h) => h.from === 'drill' && h.at >= midnight)).length
}

/** How many positions you have drilled today, and how many of those you got on the first try. */
export function scoreToday(items: Item[], now: number): { drilled: number; right: number } {
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const firsts = items.flatMap(({ entry }) => entry.history.find((h) => h.from === 'drill' && h.at >= midnight) ?? [])
  return { drilled: firsts.length, right: firsts.filter((h) => h.ok).length }
}

/**
 * What to review today: everything that has come round again, plus the most important
 * few you have never drilled. Moves from your lines are counted apart, so that saving or
 * practicing many lines never holds up your mistakes. Expects items most important first.
 */
export function todaysItems(items: Item[], newPerDay: number, now: number): Item[] {
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const roomFor = (saved: boolean) =>
    newPerDay - items.filter(({ saved: s, entry: { history: [first] } }) => !!s === saved && first?.from === 'drill' && first.at >= midnight).length
  const room = { mistakes: roomFor(false), saved: roomFor(true) }
  return items.filter((i) => i.entry.card.due <= now && (i.entry.history.length > 0 || room[i.saved ? 'saved' : 'mistakes']-- > 0))
}
