import { Chess, type Square } from 'chess.js'
import { fenOf, play, START, turnOf } from './position'
import type { BuiltLine, Color, Game, Pin } from './types'

/** A built line can be saved from this move on, is usually long enough at the next, and has to end at the last. */
export const MIN_MOVES = 6
export const GOOD_MOVES = 8
export const MAX_MOVES = 12
/** How many half-moves that is: a line ends with your own move. */
export const fullLength = (color: Color, moves: number) => moves * 2 - (color === 'w' ? 1 : 0)

export interface Development {
  king: 'castled' | 'waiting' | 'stuck'
  /** Knights and bishops that haven't moved. */
  home: number
}

/** How far a side has got with castling and bringing its pieces out. */
export function development(key: string, color: Color): Development {
  const board = new Chess(fenOf(key))
  const rank = color === 'w' ? 1 : 8
  const is = (file: string, type: string) => {
    const p = board.get(`${file}${rank}` as Square)
    return p?.type === type && p.color === color
  }
  const may = [...key.split(' ')[2]].some((c) => c !== '-' && (c < 'a') === (color === 'w'))
  return {
    king: may ? 'waiting' : ['b', 'c', 'g', 'h'].some((f) => is(f, 'k')) ? 'castled' : 'stuck',
    home: [is('b', 'n'), is('g', 'n'), is('c', 'b'), is('f', 'b')].filter(Boolean).length,
  }
}

type Path = Pick<BuiltLine, 'color' | 'start' | 'sans'>
/** Whether a line sets all the moves another does, and maybe more. */
export const covers = (long: Path, short: Path) =>
  long.color === short.color && long.start <= short.start && long.sans.length >= short.sans.length && short.sans.every((m, i) => m === long.sans[i])

/** The same moves from the same opening are the same line. */
export const lineId = (l: Pick<BuiltLine, 'color' | 'start' | 'sans'>) => `${l.color}|${l.start}|${l.sans.join(' ')}`

export interface SetMove {
  key: string
  uci: string
  san: string
  ply: number
  yours: boolean
}

const known = new WeakMap<object, SetMove[]>()

/** The moves a line sets, for both sides. Those of the opening it starts from are not among them. */
export function setBy(l: Pick<BuiltLine, 'color' | 'start' | 'sans'>): SetMove[] {
  const seen = known.get(l)
  if (seen) return seen
  const out: SetMove[] = []
  let key = START
  for (const [ply, san] of l.sans.entries()) {
    const m = play(key, san)
    if (!m) break
    if (ply >= l.start) out.push({ key, uci: m.uci, san: m.san, ply, yours: turnOf(key) === l.color })
    key = m.key
  }
  known.set(l, out)
  return out
}

/** The moves your lines set in one position, oldest line first. Yours or your opponent's, whoever is to move. */
export const setAt = (lines: BuiltLine[], color: Color, key: string): SetMove[] => {
  const found = new Map<string, SetMove>()
  for (const l of lines) if (l.color === color) for (const m of setBy(l)) if (m.key === key && !found.has(m.uci)) found.set(m.uci, m)
  return [...found.values()]
}

/** Whether one of your lines starts with this move of yours, as part of its opening. */
export const opensLine = (lines: BuiltLine[], color: Color, key: string, uci: string): boolean =>
  lines.some((l) => l.color === color && setBy(wholeOf(l)).some((m) => m.key === key && m.uci === uci && m.yours && m.ply < l.start))

const wholes = new WeakMap<BuiltLine, BuiltLine>()
/** The same line with its opening's moves set too. */
function wholeOf(l: BuiltLine): BuiltLine {
  if (!wholes.has(l)) wholes.set(l, { ...l, start: 0 })
  return wholes.get(l)!
}

export interface LineGroup {
  color: Color
  opening: string
  /** The moves of the opening itself. */
  lead: string[]
  lines: BuiltLine[]
}

/** Lines that start from the same opening, together. */
export function groupLines(lines: BuiltLine[]): LineGroup[] {
  const groups = new Map<string, LineGroup>()
  for (const l of lines) {
    const lead = l.sans.slice(0, l.start)
    const id = `${l.color}|${lead.join(' ')}|${l.opening}`
    const group = groups.get(id)
    if (group) group.lines.push(l)
    else groups.set(id, { color: l.color, opening: l.opening, lead, lines: [l] })
  }
  return [...groups.values()]
}

const samePin = (a: Pin, b: Pin) => a.color === b.color && a.opening === b.opening && a.lead.join() === b.lead.join()
export const isPinned = (pins: Pin[], p: Pin) => pins.some((x) => samePin(x, p))
/** Pins an opening after the others, or takes its pin away. */
export const togglePin = (pins: Pin[], { color, opening, lead }: Pin): Pin[] =>
  isPinned(pins, { color, opening, lead }) ? pins.filter((x) => !samePin(x, { color, opening, lead })) : [...pins, { color, opening, lead }]

/** Pinned openings first, in the order you pinned them, even those with no lines yet. */
export const pinnedFirst = (groups: LineGroup[], pins: Pin[]): LineGroup[] => [
  ...pins.map((p) => groups.find((g) => samePin(g, p)) ?? { ...p, lines: [] }),
  ...groups.filter((g) => !isPinned(pins, g)),
]

/** The openings you have lines in, those you reach most in your games first. */
export function mostPlayed(groups: LineGroup[], games: Pick<Game, 'color' | 'keys'>[]): LineGroup[] {
  const times = new Map(groups.map((g) => {
    const key = g.lead.reduce((key, san) => play(key, san)?.key ?? key, START)
    return [g, games.filter((x) => x.color === g.color && x.keys.includes(key)).length]
  }))
  return [...groups].sort((a, b) => times.get(b)! - times.get(a)!)
}

/** Spells names the same however they are typed, so "karo cann" finds the Caro-Kann. */
const plain = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’.]/g, '').replace(/k/g, 'c').replace(/ph/g, 'f').replace(/[^a-z0-9]+/g, ' ').trim()

/** Openings whose name has every word typed, main openings first. */
export function findOpenings(names: string[], query: string): string[] {
  const words = plain(query).split(' ').filter(Boolean)
  if (!words.length) return []
  const rank = (name: string) => (name.includes(':') ? 2 : 0) + (plain(name).startsWith(words[0]) ? 0 : 1)
  return names
    .filter((name) => words.every((w) => ` ${plain(name)}`.includes(` ${w}`)))
    .sort((a, b) => rank(a) - rank(b) || a.length - b.length)
}
