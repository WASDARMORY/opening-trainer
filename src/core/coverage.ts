import { fullLength, MIN_MOVES, setBy, type SetMove } from './lines'
import { priorityOf, likelyReplies, unfamiliar, yourMoves, type EntryLookup, type Item, type Model, type PublicLookup, type Sources } from './model'
import { entryId, nameOpening, openingsAlong, play, START, turnOf } from './position'
import { statusOf } from './srs'
import type { BuiltLine, Color, Game } from './types'

/** A position you reach with no move of your own set. */
export interface Gap {
  color: Color
  key: string
  /** The usual way there. */
  sans: string[]
  opening: string
  /** Chance of reaching it in a game, 0-1. */
  reach: number
  /** How many of your games got there. */
  games: number
}

/** Openings branch a lot at first, so with nothing set, gaps are listed from your third move on. */
const FIRST_PLY = 4
/** Gaps rarer than this are not worth a line. */
const RARE = 0.005

/**
 * The first positions without a move you set, as games usually go, most often reached first.
 * Yours are the moves you set, or your habits before that; the opponent's are the usual replies.
 */
export function findGaps(model: Model, lines: BuiltLine[], entries: EntryLookup, pub: PublicLookup, s: Sources): Gap[] {
  const { color } = model
  const set = new Map<string, Set<string>>()
  /** The moves your lines start with. Those aren't set, but you did cover them. */
  const leads = new Map<string, Set<string>>()
  const add = (to: Map<string, Set<string>>, key: string, uci: string) => to.set(key, (to.get(key) ?? new Set()).add(uci))
  for (const l of lines) {
    if (l.color !== color) continue
    for (const m of setBy({ ...l, start: 0 })) if (m.yours) add(m.ply < l.start ? leads : set, m.key, m.uci)
  }
  const spread = (key: string, ucis: Iterable<string>, chance: number) => {
    const all = [...ucis]
    return all.flatMap((uci) => {
      const next = play(key, uci)?.key
      return next ? [{ uci, next, chance: chance / all.length }] : []
    })
  }
  /** Your moves here, or null where there is a gap. */
  const mine = (key: string, ply: number) => {
    const fixed = set.get(key)
    if (fixed) return spread(key, fixed, 1)
    const entry = entries(entryId(color, key))
    if (entry?.source === 'manual') return spread(key, [entry.uci], 1)
    const lead = leads.get(key)
    if (!lead && ply >= FIRST_PLY) return null
    const habits = yourMoves(model, key, entries)
    if (!lead) return habits
    return habits.length ? [...habits.map((m) => ({ ...m, chance: m.chance / 2 })), ...spread(key, lead, 0.5)] : spread(key, lead, 1)
  }

  interface At { reach: number; best: number; ucis: string[] }
  const found = new Map<string, At>()
  const meet = (to: Map<string, At>, key: string, p: number, ucis: string[]) => {
    const was = to.get(key)
    to.set(key, { reach: (was?.reach ?? 0) + p, ...(was && was.best >= p ? { best: was.best, ucis: was.ucis } : { best: p, ucis }) })
  }
  let level = new Map<string, At>([[START, { reach: 1, best: 1, ucis: [] }]])
  for (let ply = 0; ply < fullLength(color, MIN_MOVES) && level.size; ply++) {
    const next = new Map<string, At>()
    for (const [key, { reach, ucis }] of level) {
      const moves = turnOf(key) === color ? mine(key, ply) : likelyReplies(model, key, pub, s)
      if (!moves) {
        meet(found, key, reach, ucis)
        continue
      }
      for (const m of moves) if (reach * m.chance > 1e-4) meet(next, m.next, reach * m.chance, [...ucis, m.uci])
    }
    level = next
  }
  return [...found]
    .filter(([, g]) => g.reach >= RARE)
    .sort((a, b) => b[1].reach - a[1].reach)
    .map(([key, { reach, ucis }]) => {
      const keys = [START]
      const sans: string[] = []
      for (const uci of ucis) {
        const m = play(keys.at(-1)!, uci)!
        keys.push(m.key)
        sans.push(m.san)
      }
      const games = [...(model.nodes.get(key)?.moves.values() ?? [])].reduce((n, m) => n + m.games, 0)
      return { color, key, sans, opening: nameOpening(keys).opening, reach: Math.min(1, reach), games }
    })
}

/** How often you are taken to miss a saved move that never came up in a game. */
const UNTRIED = 0.5

/**
 * Your own moves from the lines you built, to review like mistakes. Those in positions you
 * have gone wrong in are left out, as the mistake asks for the same move.
 */
export function savedItems(model: Model, lines: BuiltLine[], entries: EntryLookup, reach: Map<string, number>, skip: Set<string>, cost: number): Item[] {
  const items = new Map<string, Item>()
  for (const l of lines) {
    if (l.color !== model.color) continue
    let keys: string[] | undefined
    for (const m of setBy(l)) {
      const id = entryId(l.color, m.key)
      const entry = entries(id)
      if (!m.yours || !entry || skip.has(id)) continue
      keys ??= [START, ...setBy({ ...l, start: 0 }).map((x) => play(x.key, x.uci)!.key)]
      const seen = items.get(id)
      if (seen) {
        seen.saved!.openings.push(...openingsAlong(keys))
        continue
      }
      const played = [...(model.nodes.get(m.key)?.moves.values() ?? [])]
      const visits = played.reduce((n, x) => n + x.games, 0)
      const other = played.filter((x) => x.uci !== entry.uci).reduce((n, x) => n + x.games, 0)
      const base = {
        entry, model, cost, times: 0, missRate: visits ? other / visits : UNTRIED,
        correction: { key: m.key, ply: m.ply, opening: nameOpening(keys.slice(0, m.ply + 1)).opening, mistakes: [] },
        saved: { lead: l.sans.slice(0, m.ply), openings: openingsAlong(keys) },
        reach: Math.min(1, reach.get(m.key) ?? 0),
      }
      // A move you always find still comes round now and then.
      items.set(id, { ...base, status: statusOf(entry), priority: priorityOf({ ...base, missRate: Math.max(unfamiliar(base), 0.05) }) })
    }
  }
  return [...items.values()]
}

/** Where a game first went another way than your lines. */
export interface Left {
  by: 'you' | 'them'
  ply: number
  san: string
  /** What your lines have there. */
  line: string[]
  /** Win chance it cost you, 0 if it was fine, or undefined when that wasn't checked. */
  loss?: number
}

/** Null if the game never got to your lines, or followed one to its end. */
export function leftLine(g: Game, setAt: (key: string) => SetMove[], openingMoves: number): Left | null {
  for (const [ply, uci] of g.ucis.entries()) {
    const key = g.keys[ply]
    const set = setAt(key)
    if (!set.length || set.some((m) => m.uci === uci)) continue
    const by = turnOf(key) === g.color ? 'you' : 'them'
    // Another reply can lead back to a position you have covered.
    if (by === 'them' && g.keys[ply + 1] && setAt(g.keys[ply + 1]).length) continue
    const left: Left = { by, ply, san: g.sans[ply], line: set.map((m) => m.san) }
    if (by === 'them' || !g.analysis) return left
    const mistake = g.analysis.mistake
    // The check stops at the first mistake, and at the number of moves you chose.
    if (mistake?.ply === ply) left.loss = mistake.loss
    else if (mistake ? ply < mistake.ply : ply < openingMoves * 2) left.loss = 0
    return left
  }
  return null
}
