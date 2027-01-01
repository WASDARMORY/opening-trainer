import { describe, expect, it } from 'vitest'
import { buildModel, type Item } from '../src/core/model'
import { byOpening, cleanMoves, periods, sessionFor, studied, summarize, trend, workOn } from '../src/core/progress'
import type { Entry, Review } from '../src/core/types'
import { checked, DAY, game, NOW } from './helpers'

const ITALIAN = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5'
const entry = (id: string, history: Review[]) => ({ id, history }) as Entry

describe('progress', () => {
  it('counts your own good moves before the first mistake', () => {
    expect(cleanMoves(checked(game(ITALIAN, { color: 'b' }), 9), 12)).toBe(4)
    expect(cleanMoves(checked(game(ITALIAN), 8), 12)).toBe(4)
    expect(cleanMoves(checked(game('1. e4 e5 2. Nf3')), 12)).toBe(2)
    expect(cleanMoves(checked(game('1. e4 e5 2. Nf3', { color: 'b' })), 12)).toBe(1)
    expect(cleanMoves(checked(game(ITALIAN)), 3)).toBe(3)
  })

  it('works out rates, and copes with no games', () => {
    const s = summarize([checked(game(ITALIAN), 8), checked(game('1. e4 e5'))], 12)
    expect(s).toEqual({ games: 2, mistakeRate: 0.5, cleanMoves: 2.5 })
    expect(summarize([], 12)).toEqual({ games: 0, mistakeRate: 0, cleanMoves: 0 })
  })

  it('groups by week, then by month for longer spans, oldest first', () => {
    const at = (days: number[]) => days.map((d) => checked(game('1. e4 e5', { daysAgo: d })))
    const weeks = periods(at([0, 1, 8, 30]), 12)
    expect(weeks.by).toBe('week')
    expect(weeks.list.reduce((n, p) => n + p.games, 0)).toBe(4)
    expect(weeks.list.map((p) => p.start)).toEqual(weeks.list.map((p) => p.start).toSorted((a, b) => a - b))
    const months = periods(at(Array.from({ length: 40 }, (_, i) => i * 20)), 12)
    expect(months.by).toBe('month')
    expect(months.list.length).toBe(12)
  })

  it('only counts real games after a position was drilled', () => {
    const e = entry('x', [
      { at: 1, ok: false, from: 'game' }, { at: 2, ok: true, from: 'drill' },
      { at: 3, ok: true, from: 'game' }, { at: 4, ok: false, from: 'game' },
    ])
    expect(studied([e, entry('y', [{ at: 5, ok: true, from: 'game' }])])).toEqual({ right: 1, wrong: 1 })
  })

  it('only calls a clear change, over enough games, a change', () => {
    const s = (games: number, mistakeRate: number) => ({ games, mistakeRate, cleanMoves: 4 })
    expect(trend(s(30, 0.3), s(30, 0.6))).toBe('better')
    expect(trend(s(30, 0.6), s(30, 0.3))).toBe('worse')
    expect(trend(s(30, 0.5), s(30, 0.6))).toBe('same')
    expect(trend(s(30, 0.3), s(12, 0.6))).toBeNull()
    expect(trend(s(8, 0), s(0, 0))).toBeNull()
  })

  it('suggests the opening with the most mistakes left to learn', () => {
    const italian = Array.from({ length: 3 }, () => checked(game(ITALIAN, { color: 'b' }), 9))
    const french = Array.from({ length: 2 }, () => checked(game('1. e4 e6 2. d4 h6', { color: 'b' }), 3))
    const rows = byOpening([...italian, ...french], 12)
    const item = (games: typeof italian, status: Item['status']) =>
      ({ entry: { color: 'b' }, status, correction: { mistakes: [{ games }] } }) as unknown as Item
    const family = (...items: Item[]) => workOn(items, rows)?.family
    const [first, second] = [rows[0].family, rows[1].family]
    expect(first).not.toBe(second)
    expect(family(item(french, 'new'), item(italian, 'missed'))).toBe(first)
    expect(family(item(french, 'new'), item(italian, 'known'))).toBe(second)
    expect(family(item(french, 'known'), item(italian, 'known'))).toBeUndefined()
  })

  it('scores each opening by color', () => {
    const list = ['1-0', '0-1', '1/2-1/2'].map((result) => checked(game(ITALIAN, { result })))
    const rows = byOpening([...list, checked(game(ITALIAN, { color: 'b' }))], 12)
    expect(rows.map((r) => [r.color, r.games, r.score])).toEqual([['w', 3, 0.5], ['b', 1, 0]])
  })
})

describe('fixing recent games', () => {
  it('lists each position once and spots ones you had drilled', () => {
    const a = checked(game(ITALIAN, { color: 'b', daysAgo: 0 }), 9)
    const b = checked(game(ITALIAN, { color: 'b', daysAgo: 2 }), 9)
    const clean = checked(game('1. e4 e5', { daysAgo: 1 }))
    const id = `b|${a.keys[9]}`
    const run = (h: Review[]) => sessionFor([a, clean, b], (x) => (x === id ? entry(id, h) : undefined))
    const s = run([])
    expect([s.games.length, s.withMistake, s.positions.length, s.positions[0].games.length]).toEqual([3, 2, 1, 2])
    expect(s.positions[0].repeat).toBe(false)
    expect(run([{ at: NOW - DAY, ok: true, from: 'drill' }]).positions[0].repeat).toBe(true)
    expect(run([{ at: NOW + DAY, ok: true, from: 'drill' }]).positions[0].repeat).toBe(false)
  })
})

it('does not treat moves past the checked opening as known good', () => {
  const g = checked(game(ITALIAN))
  g.analysis!.sig = '5/2/12/18'
  const { nodes } = buildModel([g], 'w', NOW)
  const move = (ply: number) => nodes.get(g.keys[ply])?.moves.get(g.ucis[ply])
  expect(move(2)).toMatchObject({ games: 1, good: 1 })
  expect(move(4)).toMatchObject({ games: 1, good: 0 })
})
