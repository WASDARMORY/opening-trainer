import type { Card, Entry, Game, Review } from './types'

const DAY = 86_400_000
/** Days until the next review after each success in a row. */
export const INTERVALS = [0, 1, 3, 7, 16, 35, 90]
const KNOWN_STAGE = 4

export const newCard = (now: number): Card => ({ stage: 0, due: now, passes: 0, fails: 0 })

/**
 * Records a result. Success in a real game always counts; success in a drill only
 * moves the schedule on if the card was due, so cramming does not fake progress.
 */
export function grade(entry: Entry, ok: boolean, at: number, from: Review['from']): Entry {
  const c = entry.card
  let card: Card
  if (!ok) card = { ...c, stage: 0, due: at, fails: c.fails + 1 }
  else if (from === 'game' || at >= c.due) {
    const stage = Math.min(c.stage + 1, INTERVALS.length - 1)
    card = { ...c, stage, due: at + INTERVALS[stage] * DAY, passes: c.passes + 1 }
  } else card = { ...c, passes: c.passes + 1 }
  return { ...entry, card, history: [...entry.history, { at, ok, from }] }
}

/** 1 = not known at all, falling towards 0 as the card moves up the schedule. */
export const weakness = (card: Card) => 1 - card.stage / INTERVALS.length

export type Status = 'new' | 'learning' | 'known' | 'missed' | 'forgotten'

export function statusOf(entry: Entry): Status {
  const last = entry.history.at(-1)
  if (!last) return 'new'
  if (!last.ok) return entry.history.some((h) => h.ok) ? 'forgotten' : 'missed'
  return entry.card.stage >= KNOWN_STAGE ? 'known' : 'learning'
}

/**
 * Uses real games as reviews: playing the right move is a pass, repeating a known
 * mistake is a fail. Games from before the position was recorded don't count.
 */
export function reviewFromGame(
  game: Game,
  lookup: (key: string) => Entry | undefined,
  isMistake: (key: string, uci: string) => boolean,
): Entry[] {
  const changed = new Map<string, Entry>()
  for (let ply = game.color === 'w' ? 0 : 1; ply < game.ucis.length; ply += 2) {
    const key = game.keys[ply]
    const entry = changed.get(key) ?? lookup(key)
    if (!entry || game.endTime <= entry.createdAt) continue
    const uci = game.ucis[ply]
    if (uci === entry.uci) changed.set(key, grade(entry, true, game.endTime, 'game'))
    else if (!entry.accepted.includes(uci) && isMistake(key, uci))
      changed.set(key, grade(entry, false, game.endTime, 'game'))
  }
  return [...changed.values()]
}
