import { nameOpening, play, START } from './position'
import type { Color, Game, TimeClass } from './types'

/** 20 full moves: more than the longest opening the settings allow. */
export const STORED_PLIES = 40

export function splitPgn(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n(?=\[Event )/)
    .map((g) => g.trim())
    .filter(Boolean)
}

export function readTags(pgn: string): Record<string, string> {
  const tags: Record<string, string> = {}
  for (const m of pgn.matchAll(/^\[(\w+) "((?:[^"\\]|\\.)*)"\]/gm)) tags[m[1]] = m[2]
  return tags
}

/** Pulls the SAN moves of the main line out of PGN movetext. */
export function readMoves(pgn: string): string[] {
  let body = pgn
    .replace(/^\[.*\]\s*$/gm, '')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ')
  while (/\([^()]*\)/.test(body)) body = body.replace(/\([^()]*\)/g, ' ')
  return body
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.+/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t))
    .map((t) => t.replace(/[!?]+$/, ''))
}

export function playOpening(sans: string[]) {
  const out = { ucis: [] as string[], sans: [] as string[], keys: [START] }
  let key = START
  for (const san of sans.slice(0, STORED_PLIES)) {
    const m = play(key, san)
    if (!m) break
    out.ucis.push(m.uci)
    out.sans.push(m.san)
    out.keys.push(m.key)
    key = m.key
  }
  return out
}

/** Estimated game length, using the usual 40-move convention. */
export function timeClassOf(control: string): TimeClass {
  if (!control || control === '-' || control.includes('/')) return 'daily'
  const [base, inc = '0'] = control.split('+')
  const seconds = Number(base) + 40 * Number(inc)
  return seconds < 180 ? 'bullet' : seconds < 600 ? 'blitz' : 'rapid'
}

function hash(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

export interface GameMeta {
  id?: string
  url?: string
  endTime?: number
  timeClass?: TimeClass
  rated?: boolean
}

/**
 * Builds a game from PGN. Returns null for anything that should not be used:
 * unfinished games, variants, custom start positions, or games by other players.
 */
export function gameFromPgn(pgn: string, username: string, meta: GameMeta = {}): Game | null {
  const tags = readTags(pgn)
  const me = username.trim().toLowerCase()
  const color: Color | null =
    tags.White?.toLowerCase() === me ? 'w' : tags.Black?.toLowerCase() === me ? 'b' : null
  if (!color) return null
  if (!['1-0', '0-1', '1/2-1/2'].includes(tags.Result)) return null
  if (tags.FEN || tags.SetUp === '1') return null
  if (tags.Variant && !/^(standard|chess)$/i.test(tags.Variant)) return null

  const opening = playOpening(readMoves(pgn))
  if (opening.ucis.length < 2) return null

  const url = meta.url ?? tags.Link ?? (/^https?:/.test(tags.Site ?? '') ? tags.Site : undefined)
  const date = (tags.EndDate ?? tags.UTCDate ?? tags.Date ?? '').replace(/\./g, '-')
  const time = tags.EndTime?.split(' ')[0] ?? tags.UTCTime ?? '00:00:00'
  const parsed = Date.parse(`${date}T${time.padStart(8, '0')}Z`)
  const won = tags.Result === (color === 'w' ? '1-0' : '0-1')

  return {
    id: meta.id ?? url ?? `pgn-${hash(pgn)}`,
    url,
    endTime: meta.endTime ?? (Number.isNaN(parsed) ? 0 : parsed),
    timeClass: meta.timeClass ?? timeClassOf(tags.TimeControl),
    rated: meta.rated ?? !/casual|unrated/i.test(tags.Event ?? ''),
    color,
    userRating: Number(color === 'w' ? tags.WhiteElo : tags.BlackElo) || 0,
    opponent: (color === 'w' ? tags.Black : tags.White) ?? '?',
    result: tags.Result === '1/2-1/2' ? 'draw' : won ? 'win' : 'loss',
    ...opening,
    ...nameOpening(opening.keys),
  }
}
