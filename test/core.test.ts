import { describe, expect, it } from 'vitest'
import {
  buildModel, likelyReplies, lineOdds, listItems, pickWeighted, reachChances, replyOdds, reviewWeights,
} from '../src/core/model'
import { gameFromPgn, readMoves, splitPgn, timeClassOf } from '../src/core/pgn'
import { entryId, play, START } from '../src/core/position'
import { grade, INTERVALS, newCard, reviewFromGame, statusOf } from '../src/core/srs'
import { DEFAULT_SETTINGS, type Entry, type PublicMove } from '../src/core/types'
import { bucketsFor, readMoves as readPublic } from '../src/services/explorer'
import { fromApi } from '../src/services/chesscom'
import { checked, DAY, game, NOW } from './helpers'

const after = (...sans: string[]) => sans.reduce((k, s) => play(k, s)!.key, START)
const S = DEFAULT_SETTINGS.drill
const own = { ownGames: true, publicGames: false, recent: false }
const none = () => undefined

function entry(color: 'w' | 'b', key: string, san: string): Entry {
  const m = play(key, san)!
  return {
    id: entryId(color, key), color, key, uci: m.uci, san: m.san, source: 'engine',
    accepted: [], line: [], card: newCard(NOW), history: [], createdAt: NOW,
  }
}

describe('reading games', () => {
  it('ignores clocks, comments, variations and annotations', () => {
    expect(
      readMoves('[Event "x"]\n\n1. e4 {[%clk 0:09:58]} 1... e5 {a (b) c} 2. Nf3! (2. f4 exf4 (2... d5)) 2... Nc6 $1 1-0'),
    ).toEqual(['e4', 'e5', 'Nf3', 'Nc6'])
  })

  it('skips games that are unfinished, variants, custom starts or not yours', () => {
    const pgn = (tags: string, result = '1-0') =>
      `[White "me"]\n[Black "x"]\n[Result "${result}"]\n${tags}\n\n1. e4 e5 2. Nf3 ${result}`
    expect(gameFromPgn(pgn(''), 'ME')).not.toBeNull()
    expect(gameFromPgn(pgn('', '*'), 'me')).toBeNull()
    expect(gameFromPgn(pgn('[Variant "Chess960"]'), 'me')).toBeNull()
    expect(gameFromPgn(pgn('[SetUp "1"]'), 'me')).toBeNull()
    expect(gameFromPgn(pgn(''), 'someone')).toBeNull()
  })

  it('names the opening and splits files', () => {
    expect(game('1. e4 c6 2. d4 d5').opening).toMatch(/^Caro-Kann/)
    expect(splitPgn('[Event "a"]\n\n1. e4 *\n\n[Event "b"]\n\n1. d4 *\n')).toHaveLength(2)
  })

  it('classifies time controls', () => {
    expect(['60', '180+2', '600', '1/86400'].map(timeClassOf)).toEqual(['bullet', 'blitz', 'rapid', 'daily'])
  })

  it('reads the Chess.com format and drops variants', () => {
    const api = {
      url: 'https://www.chess.com/game/live/1', end_time: 1_790_000_000, rated: true,
      time_class: 'rapid' as const, rules: 'chess',
      pgn: '[White "Me"]\n[Black "x"]\n[Result "0-1"]\n[WhiteElo "1200"]\n\n1. e4 {[%clk 0:10:00]} 1... e5 0-1',
    }
    expect(fromApi(api, 'me')).toMatchObject({ color: 'w', result: 'loss', userRating: 1200, endTime: 1_790_000_000_000 })
    expect(fromApi({ ...api, rules: 'chess960' }, 'me')).toBeNull()
  })
})

describe('positions', () => {
  it('merges transpositions', () => {
    expect(after('d4', 'Nf6', 'c4', 'e6')).toBe(after('c4', 'e6', 'd4', 'Nf6'))
  })
  it('keeps en passant only when it can be played', () => {
    expect(after('e4').split(' ')[3]).toBe('-')
    expect(after('e4', 'a6', 'e5', 'd5').split(' ')[3]).toBe('d6')
  })
})

describe('reply odds', () => {
  const games = [
    ...Array.from({ length: 5 }, () => game('1. e4 e5 2. Nf3 Nc6')),
    ...Array.from({ length: 2 }, () => game('1. e4 c5 2. Nf3 d6')),
    game('1. e4 c6 2. d4 d5'),
  ]
  const model = buildModel(games, 'w', NOW)
  const pub: PublicMove[] = [
    { uci: 'c7c5', san: 'c5', games: 600 },
    { uci: 'e7e6', san: 'e6', games: 400 },
  ]
  const odds = (s: typeof own, key = after('e4')) =>
    Object.fromEntries(replyOdds(model, key, () => pub, s).map((o) => [o.san, o.chance]))

  it('uses only your games when public games are off', () => {
    expect(odds(own)).toEqual({ e5: 5 / 8, c5: 2 / 8, c6: 1 / 8 })
  })
  it('recalculates from the position reached', () => {
    expect(odds(own, after('e4', 'c6', 'd4'))).toEqual({ d5: 1 })
  })
  it('uses only public games when yours are off', () => {
    expect(odds({ ...own, ownGames: false, publicGames: true })).toEqual({ c5: 0.6, e6: 0.4 })
  })
  it('blends both, adding up to 1', () => {
    const o = odds({ ...own, publicGames: true })
    expect(o.c5).toBeCloseTo((2 + 10 * 0.6) / 18)
    expect(o.e6).toBeCloseTo((10 * 0.4) / 18)
    expect(Object.values(o).reduce((a, b) => a + b)).toBeCloseTo(1)
  })
  it('ignores your games when choosing what to learn, unless there is nothing else', () => {
    const likely = (pub2: PublicMove[] | undefined, s = own) => Object.fromEntries(likelyReplies(model, after('e4'), () => pub2, s).map((o) => [o.san, o.chance]))
    // Whatever the drills use
    expect(likely(pub)).toEqual({ c5: 0.6, e6: 0.4 })
    expect(likely(pub, { ...own, publicGames: true })).toEqual({ c5: 0.6, e6: 0.4 })
    expect(likely(undefined)).toEqual({ e5: 5 / 8, c5: 2 / 8, c6: 1 / 8 })
    expect(likely([])).toEqual(likely(undefined))
  })
  it('counts recent games more when asked', () => {
    const m = buildModel([game('1. e4 e5', { daysAgo: 360 }), game('1. e4 c5')], 'w', NOW)
    const o = replyOdds(m, after('e4'), none, { ...own, recent: true })
    expect(o[0].san).toBe('c5')
    expect(o[0].chance).toBeCloseTo(16 / 17)
  })
})

describe('priorities', () => {
  // Common small mistake in 1...e5, rare big one in 1...c6.
  const games = [
    ...Array.from({ length: 18 }, () => checked(game('1. e4 e5 2. Qh5 Nc6'), 2, 6)),
    ...Array.from({ length: 2 }, () => checked(game('1. e4 c6 2. Ke2 d5'), 2, 30)),
  ]
  const e5 = entry('w', after('e4', 'e5'), 'Nf3')
  const c6 = entry('w', after('e4', 'c6'), 'd4')
  const entries = new Map([e5, c6].map((e) => [e.id, e]))
  const model = buildModel(games, 'w', NOW)
  const reach = reachChances(model, (id) => entries.get(id), none, own)
  const items = listItems(model, (id) => entries.get(id), reach)
  const off = { frequency: false, cost: false, weakness: false }

  it('works out how often you reach each position', () => {
    expect(reach.get(e5.key)).toBeCloseTo(0.9)
    expect(reach.get(c6.key)).toBeCloseTo(0.1)
  })
  it('follows your recorded move, not the old mistake', () => {
    expect(reach.has(after('e4', 'e5', 'Qh5'))).toBe(false)
    expect(reach.get(after('e4', 'e5', 'Nf3'))).toBeCloseTo(0.9)
  })
  it('obeys each weighting switch', () => {
    const w = (review: typeof off, keepRare = false) =>
      reviewWeights(items, { ...S, keepRare, review }, 5).map((x) => +x.toFixed(3))
    expect(items.map((i) => i.entry.san)).toEqual(['Nf3', 'd4'])
    expect(w({ ...off, frequency: true })).toEqual([0.9, 0.1])
    expect(w({ ...off, cost: true })).toEqual([0.167, 0.833])
    expect(w(off)).toEqual([0.5, 0.5])
  })
  it('ranks a mistake you always make above a one-off in a position you usually get right', () => {
    const black = [
      ...Array.from({ length: 4 }, () => checked(game('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 h5', { color: 'b' }), 7, 9)),
      checked(game('1. e4 e5 2. Nf3 f6', { color: 'b' }), 3, 15),
    ]
    const m = buildModel(black, 'b', NOW)
    const always = entry('b', after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3'), 'd6')
    const once = entry('b', after('e4', 'e5', 'Nf3'), 'Nc6')
    const find = (id: string) => [always, once].find((e) => e.id === id)
    const ranked = listItems(m, find, reachChances(m, find, none, own))
    expect(ranked.map((i) => [i.entry.san, i.missRate])).toEqual([['d6', 1], ['Nc6', 0.2]])
  })
  it('steers line play to weak spots only when asked', () => {
    const base = replyOdds(model, after('e4'), none, own)
    const freq = lineOdds(base, items, model, { ...S, keepRare: false }, 5)
    expect(freq.map((o) => [o.san, +o.chance.toFixed(2)])).toEqual([['e5', 0.9], ['c6', 0.1]])
    const costly = lineOdds(base, items, model, { ...S, keepRare: false, line: { ...off, cost: true } }, 5)
    expect(costly[0].san).toBe('c6')
  })
  it('drops a mistake once you choose that move as yours', () => {
    const mine = new Map([[e5.id, entry('w', e5.key, 'Qh5')]])
    expect(listItems(model, (id) => mine.get(id), reach)).toHaveLength(0)
    // Nor is one that a line of yours has, whatever else is set there
    expect(listItems(model, (id) => entries.get(id), reach, () => true)).toHaveLength(0)
  })
  it('picks in proportion to weight', () => {
    expect([0, 0.89, 0.91, 0.999].map((r) => pickWeighted([0.9, 0.1], r))).toEqual([0, 0, 1, 1])
  })
})

describe('spaced repetition', () => {
  const e = entry('w', after('e4', 'e5'), 'Nf3')
  it('spaces out passes and resets on a fail', () => {
    const once = grade(e, true, NOW, 'drill')
    expect(once.card.due).toBe(NOW + INTERVALS[1] * DAY)
    const early = grade(once, true, NOW + 1000, 'drill')
    expect(early.card.stage).toBe(1)
    const missed = grade(once, false, NOW + DAY, 'game')
    expect(missed.card).toMatchObject({ stage: 0, due: NOW + DAY })
    expect(statusOf(missed)).toBe('forgotten')
    expect(statusOf(grade(e, false, NOW, 'drill'))).toBe('missed')
  })
  it('treats later real games as reviews, and ignores earlier ones', () => {
    const review = (moves: string, daysAgo: number) =>
      reviewFromGame(game(moves, { daysAgo }), (k) => (k === e.key ? e : undefined), (_, u) => u === 'd1h5')
    expect(review('1. e4 e5 2. Nf3 Nc6', -1)[0].history.at(-1)).toMatchObject({ ok: true, from: 'game' })
    expect(review('1. e4 e5 2. Qh5 Nc6', -1)[0].history.at(-1)).toMatchObject({ ok: false })
    expect(review('1. e4 e5 2. Bc4 Nc6', -1)).toHaveLength(0)
    expect(review('1. e4 e5 2. Qh5 Nc6', 1)).toHaveLength(0)
  })
})

describe('Lichess data', () => {
  it('picks rating bands and reads castling by SAN', () => {
    expect(bucketsFor(1250)).toEqual([1400, 1600])
    expect(bucketsFor(3000)).toEqual([2500])
    const key = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5')
    expect(readPublic(key, [{ san: 'O-O', white: 1, draws: 1, black: 1 }])).toEqual([
      { uci: 'e1g1', san: 'O-O', games: 3, white: 1, black: 1 },
    ])
  })
})
