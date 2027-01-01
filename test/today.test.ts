import { expect, it } from 'vitest'
import { doneToday, scoreToday, todaysItems, type Item } from '../src/core/model'
import type { Review } from '../src/core/types'

const now = new Date(2026, 5, 10, 15).getTime()
const hours = (n: number) => now - n * 3_600_000
const item = (id: string, due: number, ...history: Review[]) => ({ entry: { id, card: { due }, history } }) as unknown as Item
const ids = (items: Item[], max: number) => todaysItems(items, max, now).map((i) => i.entry.id)
const drill = (at: number): Review => ({ at, ok: false, from: 'drill' })

it('brings in the most important new positions, and every one that came round again', () => {
  const items = [item('a', hours(1)), item('b', hours(1)), item('old', hours(2), drill(hours(50))), item('c', hours(1)), item('later', now + 1, drill(hours(50)))]
  expect(ids(items, 2)).toEqual(['a', 'b', 'old'])
  expect(ids(items, 1000)).toEqual(['a', 'b', 'old', 'c'])
})

it('counts new positions started today, so finishing some does not bring in more', () => {
  const items = [item('missed', hours(1), drill(hours(1))), item('passed', now + 1, drill(hours(2))), item('a', hours(1)), item('b', hours(1))]
  expect(ids(items, 3)).toEqual(['missed', 'a'])
  // Yesterday's don't count, nor does a position you met in a real game.
  expect(ids([item('y', now + 1, drill(hours(20))), item('g', now + 1, { at: hours(1), ok: true, from: 'game' }), item('a', hours(1))], 1)).toEqual(['a'])
})

it('counts a position as done once it was drilled today and is not due again', () => {
  const items = [item('passed', now + 1, drill(hours(2))), item('missed', hours(1), drill(hours(1))), item('yesterday', now + 1, drill(hours(20))), item('new', hours(1))]
  expect(doneToday(items, now)).toBe(1)
})

it('scores the first try of the day at each position', () => {
  const pass = (at: number): Review => ({ at, ok: true, from: 'drill' })
  const game = (at: number): Review => ({ at, ok: true, from: 'game' })
  const items = [
    item('missed, then right', 0, drill(hours(2)), pass(hours(1))), item('right', 0, drill(hours(40)), pass(hours(1))),
    item('yesterday', 0, pass(hours(20))), item('only played', 0, game(hours(1))), item('new', 0),
  ]
  expect(scoreToday(items, now)).toEqual({ drilled: 2, right: 1 })
})
