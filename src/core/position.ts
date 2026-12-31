import { Chess } from 'chess.js'
import openings from '../data/openings.json'
import type { Color } from './types'

const names = openings as unknown as Record<string, [string, string]>

/** Board, side to move, castling and en passant: enough to merge transpositions. */
export const keyOf = (fen: string) => fen.split(' ').slice(0, 4).join(' ')
export const fenOf = (key: string) => `${key} 0 1`
export const START = keyOf(new Chess().fen())
export const turnOf = (key: string) => key.split(' ')[1] as Color
export const entryId = (color: Color, key: string) => `${color}|${key}`

export interface Played {
  uci: string
  san: string
  key: string
}

/** Plays a move given as UCI or SAN. Returns null if it is illegal. */
export function play(key: string, move: string): Played | null {
  const chess = new Chess(fenOf(key))
  try {
    const uci = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(move)
    const m = chess.move(uci ? { from: uci[1], to: uci[2], promotion: uci[3] } : move)
    return { uci: m.lan, san: m.san, key: keyOf(chess.fen()) }
  } catch {
    return null
  }
}

/** Turns a UCI line into SAN, stopping at the first move that does not fit. */
export function toSan(key: string, ucis: string[], max = 6): string[] {
  const out: string[] = []
  for (const uci of ucis.slice(0, max)) {
    const m = play(key, uci)
    if (!m) break
    out.push(m.san)
    key = m.key
  }
  return out
}

export const openingAt = (key: string) => names[key]

/** The most specific named opening reached along a path of positions. */
export function nameOpening(keys: string[]): { eco: string; opening: string } {
  for (let i = keys.length - 1; i >= 0; i--) {
    const hit = names[keys[i]]
    if (hit) return { eco: hit[0], opening: hit[1] }
  }
  return { eco: '', opening: 'Unnamed opening' }
}

export const familyOf = (opening: string) => opening.split(':')[0]

/** Formats SAN moves with move numbers, given the ply of the first one. */
export function numbered(sans: string[], ply: number): string {
  return sans
    .map((san, i) => {
      const p = ply + i
      if (p % 2 === 0) return `${p / 2 + 1}. ${san}`
      return i === 0 ? `${(p + 1) / 2}... ${san}` : san
    })
    .join(' ')
}
