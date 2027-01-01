import { expect, it } from 'vitest'
import { findGaps, leftLine, savedItems } from '../src/core/coverage'
import { lineId, setAt } from '../src/core/lines'
import { buildModel, inScope, todaysItems } from '../src/core/model'
import { entryId, play, START } from '../src/core/position'
import { newCard } from '../src/core/srs'
import type { BuiltLine, Entry } from '../src/core/types'
import { checked, game, NOW } from './helpers'

const line = (start: number, text: string): BuiltLine => {
  const l = { color: 'w' as const, opening: 'Vienna Game', start, sans: text.split(' ') }
  return { ...l, id: lineId(l), createdAt: 0, before: {} }
}
const after = (...sans: string[]) => sans.reduce((key, san) => play(key, san)!.key, START)
const own = { ownGames: true, publicGames: false, recent: false }
const vienna = line(3, 'e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4 Nf3 Be7 d4')
const games = [
  ...Array.from({ length: 3 }, () => game('1. e4 e5 2. Nc3 Nf6 3. f4 d5 4. fxe5 Nxe4 5. Nf3 Nc6 6. d3')),
  ...Array.from({ length: 2 }, () => game('1. e4 e5 2. Nc3 Nc6 3. Bc4 Nf6 4. d3')),
  game('1. e4 c5 2. Nf3 d6 3. d4 cxd4'),
]
const gaps = (lines: BuiltLine[], entries = new Map<string, Entry>()) => findGaps(buildModel(games, 'w', NOW), lines, (id) => entries.get(id), () => undefined, own)
const entry = (key: string, uci: string): Entry => ({
  id: entryId('w', key), color: 'w', key, uci, san: play(key, uci)!.san, source: 'manual', accepted: [], line: [], card: newCard(NOW), history: [], createdAt: NOW,
})

it('lists the first positions off your lines, most often reached first', () => {
  const found = gaps([vienna])
  expect(found.map((g) => [g.sans.join(' '), g.games])).toEqual([
    ['e4 e5 Nc3 Nc6', 2], ['e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4 Nf3 Nc6', 3], ['e4 c5 Nf3 d6', 1],
  ].sort((a, b) => found.findIndex((g) => g.sans.join(' ') === a[0]) - found.findIndex((g) => g.sans.join(' ') === b[0])))
  expect(found.map((g) => g.reach)).toEqual(found.map((g) => g.reach).sort((a, b) => b - a))
})

it('closes a gap once a move is set there, by a line or on its own', () => {
  const key = after('e4', 'e5', 'Nc3', 'Nc6')
  const has = (lines: BuiltLine[], entries?: Map<string, Entry>) => gaps(lines, entries).some((g) => g.key === key)
  expect([
    has([]), has([vienna, line(3, 'e4 e5 Nc3 Nc6 f4 exf4 Nf3 g5 d4 g4 Bc4')]), has([vienna], new Map([[entryId('w', key), entry(key, 'f1c4')]])),
  ]).toEqual([true, false, false])
})

it('says where a game left your lines, and what it cost', () => {
  const at = (key: string) => setAt([vienna], 'w', key)
  const left = (g: ReturnType<typeof game>) => leftLine(g, at, 6)
  expect(left(games[0])).toMatchObject({ by: 'them', ply: 9, san: 'Nc6', line: ['Be7'] })
  const wrong = game('1. e4 e5 2. Nc3 Nf6 3. Nf3 Nc6 4. d4')
  expect(left(wrong)).toEqual({ by: 'you', ply: 4, san: 'Nf3', line: ['f4'] })
  expect([left(checked(wrong, 4, 9))?.loss, left(checked(wrong))?.loss, left(checked(wrong, 6))?.loss, left(checked(wrong, 2))?.loss]).toEqual([9, 0, 0, undefined])
  expect(left(games[5])).toBeNull()
  expect(left(game('1. e4 e5 2. Nc3 Nf6 3. f4 d5 4. fxe5 Nxe4 5. Nf3 Be7 6. d4 O-O'))).toBeNull()
})

it('brings moves from your lines into review, without holding up mistakes', () => {
  const keys = [3, 5, 7, 9].map((n) => after(...vienna.sans.slice(0, n + 1)))
  const entries = new Map(keys.map((key, i) => [entryId('w', key), entry(key, play(key, vienna.sans[4 + i * 2])!.uci)]))
  const model = buildModel(games, 'w', NOW)
  const items = savedItems(model, [vienna], (id) => entries.get(id), new Map(), new Set([entryId('w', keys[0])]), 5)
  expect(items.map((i) => [i.entry.san, i.saved!.lead.length])).toEqual([['fxe5', 6], ['Nf3', 8], ['d4', 10]])
  const pick = (o: string) => items.filter((i) => inScope(i, { color: 'both', openings: [`w|${o}`] })).length
  expect([pick('Vienna Game'), pick('Sicilian Defense')]).toEqual([3, 0])
  const mistake = { ...items[0], saved: undefined }
  expect(todaysItems([items[0], items[1], mistake], 1, NOW)).toEqual([items[0], mistake])
})
