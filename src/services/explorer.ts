import { fenOf, play } from '../core/position'
import type { PublicMove, TimeClass } from '../core/types'

/** Lichess's opening explorer. Games by rating need a token; master games don't. */
const API = 'https://explorer.lichess.ovh'
const BUCKETS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500]
/** Lichess ratings usually run a couple of hundred points above Chess.com's. */
const OFFSET = 200

export class ExplorerError extends Error {}

export function bucketsFor(chesscomRating: number): number[] {
  const rating = (chesscomRating || 1200) + OFFSET
  const i = BUCKETS.findLastIndex((b) => b <= rating)
  return BUCKETS.slice(Math.max(0, i), i + 2)
}

const SPEEDS: Record<TimeClass, string> = {
  bullet: 'bullet', blitz: 'blitz', rapid: 'rapid,classical', daily: 'correspondence',
}

interface ApiMove {
  san: string
  white: number
  draws: number
  black: number
}

/** Reads moves by SAN, because castling is written differently in Lichess's UCI. */
export function readMoves(key: string, moves: ApiMove[]): PublicMove[] {
  return moves.flatMap((m) => {
    const played = play(key, m.san)
    return played ? [{ uci: played.uci, san: played.san, games: m.white + m.draws + m.black }] : []
  })
}

export async function fetchPublic(
  key: string,
  token: string,
  source: { masters: true } | { ratings: number[]; speeds: TimeClass[] },
): Promise<PublicMove[]> {
  const q = new URLSearchParams({ fen: fenOf(key), moves: '12', topGames: '0' })
  if (!('masters' in source)) {
    q.set('variant', 'standard')
    q.set('recentGames', '0')
    q.set('ratings', source.ratings.join(','))
    q.set('speeds', source.speeds.map((s) => SPEEDS[s]).join(','))
  }
  const url = `${API}/${'masters' in source ? 'masters' : 'lichess'}?${q}`
  let res: Response
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
  } catch {
    throw new ExplorerError("Couldn't reach Lichess, so public games are unavailable for now.")
  }
  if (res.status === 401 || res.status === 403)
    throw new ExplorerError('Lichess rejected the token. Check it in Settings.')
  if (res.status === 429)
    throw new ExplorerError('Lichess asked us to slow down. Public games will be back in a minute.')
  if (!res.ok) throw new ExplorerError(`Lichess answered with an error (${res.status}).`)
  const data = (await res.json()) as { moves?: ApiMove[] }
  return readMoves(key, data.moves ?? [])
}
