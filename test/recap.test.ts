import { expect, it } from 'vitest'
import { recapOf } from '../src/core/recap'
import { checked, game } from './helpers'

const ITALIAN = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5'
const all = () => true

it('lists games with a mistake, newest first, and those that went the same way once', () => {
  const old = checked(game(`${ITALIAN} Nxd5`, { color: 'b', daysAgo: 9 }), 9)
  const same = checked(game(`${ITALIAN} Nd4`, { color: 'b', daysAgo: 1 }), 9)
  const other = checked(game('1. e4 e5 2. Ke2', { daysAgo: 3 }), 2)
  const clean = checked(game('1. e4 e5 2. Nf3'))
  const { left, games, done } = recapOf([old, other, clean, game('1. d4 d5'), same], all)
  expect(left.map((r) => [r.ply, r.games.map((g) => g.id)])).toEqual([[9, [same.id, old.id]], [2, [other.id]]])
  expect([games, done]).toEqual([3, 0])
})

it('takes a game off once it is done, until another mistake is found in it', () => {
  const g = checked(game(`${ITALIAN} Nxd5`, { color: 'b' }), 9)
  const right = { ...g, recapped: g.analysis!.mistake!.key }
  expect(recapOf([right], all)).toEqual({ left: [], games: 0, done: 1 })
  const again = { ...checked(right, 3), recapped: right.recapped }
  expect(recapOf([again], all).left).toHaveLength(1)
})

it('leaves out moves that are no longer mistakes', () => {
  expect(recapOf([checked(game('1. e4 e5 2. Nc3'), 2)], () => false)).toEqual({ left: [], games: 0, done: 0 })
})
