import { expect, it } from 'vitest'
import { buildModel, colorsIn, inScope, openingStarts, pickedFor, playedOpenings, replyOdds, towards } from '../src/core/model'
import { openingsAlong, play, START } from '../src/core/position'
import { checked, game, NOW } from './helpers'

const path = (...sans: string[]) => sans.reduce((keys, san) => [...keys, play(keys.at(-1)!, san)!.key], [START])
const games = [
  game('1. e4 e5 2. Nc3 Nf6 3. f4 d5 4. fxe5 Nxe4'), game('1. e4 e5 2. Nc3 Nc6 3. f4 exf4'),
  game('1. e4 c5 2. Nf3 d6 3. d4 cxd4'), game('1. e4 c5 2. Nf3 d6 3. d4 cxd4'), game('1. e4 c5 2. Nc3 Nc6'),
  game('1. e4 e6 2. d4 d5'),
]
const model = buildModel(games, 'w', NOW)
const sans = (keys: string[], picked: string[], pub: string[] = []) => {
  const open = pub.map((san) => ({ uci: play(keys.at(-1)!, san)!.uci, san, games: 50 }))
  return towards(replyOdds(model, keys.at(-1)!, () => open), keys, picked, games, replyOdds(model, keys.at(-1)!, () => undefined)).map((o) => o.san).sort()
}

it('lists the openings you play with each color, most played first', () => {
  expect(playedOpenings(games, 'w')).toEqual([
    { family: 'Sicilian Defense', games: 3 }, { family: 'Vienna Game', games: 2 }, { family: 'French Defense', games: 1 },
  ])
  expect(playedOpenings(games, 'b')).toEqual([])
})

it('counts a game for every main opening it went through, leaving out the first steps', () => {
  const along = (moves: string) => openingsAlong(game(moves).keys)
  expect(along('1. e4 e5 2. Nc3 Nf6 3. Bc4 Nc6 4. d3')).toContain('Vienna Game')
  expect(along('1. e4 e5 2. Nc3 Nc6 3. f4 exf4 4. Nf3 g5')).toEqual(['Vienna Game'])
  expect(along('1. e4 e5 2. Nf3 Nc6 3. Bc4')).toEqual(['Italian Game'])
  expect(along('1. e4 e5')).toEqual(["King's Pawn Game"])
  expect(along('1. e4 c6 2. d4 d5 3. e5 Bf5')).toEqual(['Caro-Kann Defense'])
})

it('has the opponent head for the picked openings', () => {
  expect(sans(path('e4'), [])).toEqual(['c5', 'e5', 'e6'])
  expect(sans(path('e4'), ['Vienna Game'])).toEqual(['e5'])
  expect(sans(path('e4'), ['Vienna Game', 'French Defense'])).toEqual(['e5', 'e6'])
  // Public games do not lead it elsewhere.
  expect(sans(path('e4'), ['Vienna Game'], ['d5', 'e5', 'c6'])).toEqual(['e5'])
  // When they leave out the way there, your own games show it.
  expect(sans(path('e4'), ['Vienna Game'], ['d5', 'c6'])).toEqual(['e5'])
})

it('allows every reply once the opening is reached', () => {
  expect(sans(path('e4', 'e5', 'Nc3'), ['Vienna Game'], ['Nf6', 'Bc5', 'd6'])).toEqual(['Bc5', 'Nf6', 'd6'])
})

it('carries on as usual where no reply leads to a picked opening', () => {
  expect(sans(path('e4', 'c5', 'Nf3'), ['Vienna Game'])).toEqual(['d6'])
})

it('practices only the colors with a picked opening', () => {
  const s = (color: 'w' | 'b' | 'both', ...openings: string[]) => colorsIn({ color, openings })
  expect(s('both')).toEqual(['w', 'b'])
  expect(s('both', 'w|Vienna Game')).toEqual(['w'])
  expect(s('both', 'w|Vienna Game', 'b|Caro-Kann Defense')).toEqual(['w', 'b'])
  // Nothing picked for the color you asked for means all of it.
  expect(s('b', 'w|Vienna Game')).toEqual(['b'])
  expect(pickedFor({ openings: ['w|Vienna Game', 'b|Caro-Kann Defense'] }, 'b')).toEqual(['Caro-Kann Defense'])
})

it('reviews mistakes in the picked openings only, with the color they were picked for', () => {
  const item = (color: 'w' | 'b', moves: string) => {
    const g = checked(game(moves, { color }), color === 'w' ? 4 : 5)
    const [correction] = buildModel([g], color, NOW).corrections.values()
    return { entry: { color }, correction }
  }
  const vienna = item('w', '1. e4 e5 2. Nc3 Nf6 3. a3 d5')
  const caro = item('b', '1. e4 c6 2. d4 d5 3. Nc3 a6')
  const against = item('w', '1. e4 c6 2. d4 d5 3. a3 dxe4')
  const s = { color: 'both' as const, openings: ['w|Vienna Game', 'b|Caro-Kann Defense'] }
  expect([vienna, caro, against].map((i) => inScope(i, s))).toEqual([true, true, false])
  expect([vienna, caro, against].map((i) => inScope(i, { ...s, openings: [] }))).toEqual([true, true, true])
  expect([vienna, caro, against].map((i) => inScope(i, { ...s, color: 'b' }))).toEqual([false, true, false])
})

it('starts drills from the openings you come across, by your usual way in', () => {
  const of = (list: typeof games) => openingStarts(list, 'w', NOW).map((o) => [o.family, o.games, o.sans.join(' ')])
  expect(of(games)).toEqual([['Sicilian Defense', 3, 'e4 c5'], ['Vienna Game', 2, 'e4 e5 Nc3'], ['French Defense', 1, 'e4 e6']])
  expect(openingStarts(games, 'b', NOW)).toEqual([])
  // What you play now comes up more than what you used to
  const old = Array.from({ length: 5 }, () => game('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6', { daysAgo: 400 }))
  expect(of([...old, game('1. e4 e5 2. Nc3 Nf6')]).map(([name]) => name)).toEqual(['Vienna Game', 'Ruy Lopez'])
})
