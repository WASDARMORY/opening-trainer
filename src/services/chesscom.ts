import { gameFromPgn } from '../core/pgn'
import type { Game, TimeClass } from '../core/types'

const API = 'https://api.chess.com/pub/player'

interface ApiGame {
  url: string
  pgn?: string
  end_time: number
  rated: boolean
  time_class: TimeClass
  rules: string
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** One request at a time, backing off when Chess.com asks us to slow down. */
async function get<T>(url: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await fetch(url)
    } catch {
      throw new Error("Couldn't reach Chess.com. Check your connection, or import a PGN file instead.")
    }
    if (res.ok) return res.json() as Promise<T>
    if (res.status === 429 && attempt < 4) {
      await wait(2000 * 2 ** attempt)
      continue
    }
    if (res.status === 404) throw new Error('Chess.com has no player with that username.')
    throw new Error(`Chess.com answered with an error (${res.status}). Try again in a few minutes.`)
  }
}

export function fromApi(g: ApiGame, username: string): Game | null {
  if (g.rules !== 'chess' || !g.pgn) return null
  return gameFromPgn(g.pgn, username, {
    id: g.url, url: g.url, endTime: g.end_time * 1000, timeClass: g.time_class, rated: g.rated,
  })
}

export interface FetchOptions {
  username: string
  months: number
  /** Months already stored in full. */
  skip: Set<string>
  /** Called once the player turns out to exist, before any games arrive. */
  onFound: () => Promise<void>
  onMonth: (month: string, games: Game[]) => Promise<void>
}

/** Fetches finished games, newest month first. Only public data is used. */
export async function fetchGames({ username, months, skip, onFound, onMonth }: FetchOptions) {
  const user = encodeURIComponent(username.trim().toLowerCase())
  const { archives } = await get<{ archives: string[] }>(`${API}/${user}/games/archives`)
  if (!archives.length) throw new Error('That player has no finished games yet.')
  await onFound()
  for (const url of archives.slice(-months).reverse()) {
    const month = url.split('/').slice(-2).join('/')
    if (skip.has(month)) continue
    // Rebuild the address rather than following whatever the response contains.
    const { games } = await get<{ games: ApiGame[] }>(`${API}/${user}/games/${month}`)
    await onMonth(month, games.map((g) => fromApi(g, username)).filter((g) => g !== null))
  }
}
