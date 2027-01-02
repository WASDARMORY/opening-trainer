import { expect, it } from 'vitest'
import { candidates, crowd, pickOf, short } from '../src/core/popular'
import { bandOf } from '../src/services/explorer'

const move = (san: string, white: number, draws: number, black: number) => ({ uci: san, san, games: white + draws + black, white, black })

it('reads results for the side to move', () => {
  const moves = [move('a', 50, 10, 40), move('b', 5, 0, 5)]
  const w = crowd(moves, 'w')
  expect(w.moves.get('a')).toEqual({ games: 100, share: 100 / 110, results: { won: 0.5, drew: 0.1, lost: 0.4 } })
  expect(crowd(moves, 'b').moves.get('a')!.results).toMatchObject({ won: 0.4, lost: 0.5 })
  // Ten games are too few to say how a move does.
  // Few games still have results, but not enough to recommend a move by
  expect(w.moves.get('b')!.results).toMatchObject({ won: 0.5, lost: 0.5 })
  // Counts kept from before results were don't pretend to have any.
  const old = crowd([{ uci: 'a', san: 'a', games: 500 }], 'w')
  expect([old.games, old.score, old.moves.get('a')!.results]).toEqual([500, undefined, undefined])
})

it('calls a move a good pick when it is sound, common and does well', () => {
  const near = crowd([move('good', 300, 20, 180), move('poor', 200, 20, 280), move('rare', 40, 0, 10)], 'w')
  const pick = (uci: string, loss?: number) => pickOf(uci, loss, near)
  expect([pick('good', 1), pick('good', 6), pick('good', 12), pick('good'), pick('poor', 6), pick('poor', 0), pick('rare', 0), pick('unknown', 0)]).toEqual(['good', 'risky', null, null, null, null, null, null])
  const masters = crowd([move('poor', 90, 100, 60), move('good', 50, 80, 70)], 'w')
  expect(pickOf('poor', 0, near, masters)).toBe('good')
  // 1. e4 e5 2. Nc3 Nf6, from Lichess. What masters play most is not risky for costing a little.
  const vienna = crowd([move('g3', 733, 1111, 520), move('Bc4', 448, 731, 482), move('f4', 366, 517, 379), move('Nf3', 293, 610, 270), move('d4', 115, 100, 80)], 'w')
  const real = { g3: 2.3, Bc4: 1.5, f4: 1.8, Nf3: 0, d4: 2.2 }
  expect(Object.entries(real).map(([uci, loss]) => pickOf(uci, loss, undefined, vienna))).toEqual(['good', 'good', 'good', 'good', null])
})

it('lists set, own, engine and popular moves, the most played first', () => {
  const near = [move('a', 50, 0, 50), move('b', 30, 0, 30), move('fluke', 1, 0, 0)]
  const rows = candidates({ set: [{ uci: 'z', san: 'z' }], own: [{ uci: 'b', san: 'b', games: 4 }], engine: [{ uci: 'e', san: 'e' }], near, masters: [move('e', 40, 0, 40)] })
  expect(rows.map((r) => [r.uci, r.own, r.set])).toEqual([['a', 0, false], ['b', 4, false], ['e', 0, false], ['z', 0, true]])
  const many = Array.from({ length: 12 }, (_, i) => move(`m${i}`, 50, 0, 50))
  const few = candidates({ set: [{ uci: 'z', san: 'z' }], own: [], engine: [{ uci: 'e', san: 'e' }], near: many })
  expect([few.length, few.some((r) => r.uci === 'z'), few.some((r) => r.uci === 'e')]).toEqual([8, true, true])
})

it('names the ratings covered', () => {
  expect([bandOf([1400, 1600]), bandOf([2500])]).toEqual(['1400–1800', '2500 and up'])
})

it('recommends nothing on the strength of a few games', () => {
  const of = (games: number) => crowd([{ uci: 'a', san: 'a', games, white: games, black: 0 }, { uci: 'b', san: 'b', games: 100, white: 40, black: 40 }], 'w')
  expect([29, 30].map((n) => pickOf('a', 0, of(n)))).toEqual([null, 'good'])
})

it('writes numbers of games short, never rounding up', () => {
  expect([0, 9, 940, 999, 1000, 2050, 8538, 9999, 34_941, 999_999, 1_368_125].map(short)).toEqual(['0', '9', '940', '999', '1k', '2k', '8.5k', '9.9k', '34k', '999k', '1.3M'])
})
