import { fenOf, play } from '../core/position'
import type { PublicMove, TimeClass } from '../core/types'

/** Lichess's opening explorer. Games by rating need a token; master games don't, though its documentation lists one. */
const API = 'https://explorer.lichess.org'
const BUCKETS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500]

export class ExplorerError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message)
  }
}

/** Players who know their openings but still play like people, by Lichess rating and game speed. */
export const STRONG = { ratings: [2000, 2200], speeds: ['blitz', 'rapid'] satisfies TimeClass[] as TimeClass[] }

/** Whose games to look at: players near your rating, strong amateurs or masters. */
export type Who = 'near' | 'strong' | 'masters'

/** The ratings that groups of players cover, as Lichess counts them. */
export function bandOf(buckets: number[]): string {
  const end = BUCKETS[BUCKETS.indexOf(buckets.at(-1)!) + 1]
  return end ? `${buckets[0]}–${end}` : `${buckets[0]} and up`
}

/**
 * Roughly what a Chess.com rating is on Lichess. There is no official table. By most accounts
 * beginners are some 450 points higher there, and the gap closes at around 2200.
 */
export const onLichess = (chesscomRating: number) =>
  Math.round(chesscomRating + 450 * Math.min(1, Math.max(0, (2200 - chesscomRating) / 1400)))

/** The two groups of Lichess players on either side of your level. */
export function bucketsFor(chesscomRating: number): number[] {
  const rating = onLichess(chesscomRating || 1200)
  if (rating >= BUCKETS.at(-1)!) return BUCKETS.slice(-1)
  // The lowest group takes in everyone below 1000, so it is only for those well inside it.
  const middles = BUCKETS.slice(rating < 900 ? 1 : 2)
  const middle = middles.reduce((a, b) => (Math.abs(b - rating) < Math.abs(a - rating) ? b : a))
  const at = BUCKETS.indexOf(middle)
  return BUCKETS.slice(at - 1, at + 1)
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
    return played ? [{ uci: played.uci, san: played.san, games: m.white + m.draws + m.black, white: m.white, black: m.black }] : []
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
    throw new ExplorerError('Lichess rejected the token. Check it in Settings.', res.status)
  if (res.status === 429)
    throw new ExplorerError('Lichess limits how fast we can ask. This will carry on by itself in about a minute.', 429)
  if (!res.ok) throw new ExplorerError(`Lichess answered with an error (${res.status}).`, res.status)
  const data = (await res.json()) as { moves?: ApiMove[] }
  return readMoves(key, data.moves ?? [])
}
