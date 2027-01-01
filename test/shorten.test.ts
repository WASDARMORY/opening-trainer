import { expect, it } from 'vitest'
import { analysisSig, shorten } from '../src/core/analyze'
import { DEFAULT_SETTINGS, upgradeSettings, type Mistake } from '../src/core/types'

const s = DEFAULT_SETTINGS
const long = analysisSig({ ...s, openingMoves: 12 })
const at = (ply: number, kind: Mistake['kind'] = 'mistake') => ({ sig: long, mistake: { ply, kind } as Mistake })

it('keeps mistakes in the first 6 moves and drops later ones', () => {
  expect(s.openingMoves).toBe(6)
  expect(shorten(at(9), s)).toEqual({ sig: analysisSig(s), mistake: at(9).mistake })
  expect(shorten(at(11), s)!.mistake).not.toBeNull()
  expect(shorten(at(12), s)).toEqual({ sig: analysisSig(s), mistake: null })
  expect(shorten({ sig: long, mistake: null }, s)).toEqual({ sig: analysisSig(s), mistake: null })
})

it('checks again when the old result cannot answer the question', () => {
  expect(shorten(at(5, 'drift'), s)).toBeNull()
  expect(shorten(at(9), { ...s, threshold: 8 })).toBeNull()
  expect(shorten(at(9), { ...s, openingMoves: 15 })).toBeNull()
  expect(shorten({ sig: analysisSig(s), mistake: null }, s)).toBeNull()
})

it('shortens settings saved before the change once, keeping everything else', () => {
  const old = { username: 'me', openingMoves: 12, threshold: 7, drill: { lineMoves: 15, evalBar: false } }
  const now = upgradeSettings(old)
  expect(now).toMatchObject({ username: 'me', openingMoves: 6, threshold: 7, drill: { lineMoves: 8, evalBar: false } })
  expect(upgradeSettings({ version: 2, drill: { lineMoves: 6 } }).drill.lineMoves).toBe(8)
  expect(upgradeSettings({ version: 2, drill: { lineMoves: 10 } }).drill.lineMoves).toBe(10)
  expect(upgradeSettings({ version: 3, drill: { lineMoves: 6 } }).drill.lineMoves).toBe(6)
  // A longer length chosen afterwards stays.
  const later = { ...now, openingMoves: 10, drill: { ...now.drill, lineMoves: 10 } }
  expect(upgradeSettings(later)).toEqual(later)
  expect(upgradeSettings()).toEqual(DEFAULT_SETTINGS)
})

it('keeps an opening picked before several could be', () => {
  const now = upgradeSettings({ version: 2, drill: { family: 'Vienna Game', color: 'w' } })
  expect(now.drill).toMatchObject({ color: 'w', openings: ['w|Vienna Game', 'b|Vienna Game'] })
  expect(now.drill).not.toHaveProperty('family')
  expect(upgradeSettings({ version: 2, drill: { family: '' } }).drill.openings).toEqual([])
  expect(upgradeSettings(now)).toEqual(now)
})
