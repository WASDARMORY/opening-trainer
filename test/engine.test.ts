import { afterAll, describe, expect, it } from 'vitest'
import { chooseMove, findMistake, NoAnswer, whiteScore, winPct } from '../src/core/analyze'
import { DEFAULT_SETTINGS, type Search } from '../src/core/types'
import { parseInfo } from '../src/services/engine'
import { nodePool } from './engine-node'
import { game } from './helpers'

const pool = nodePool()
afterAll(() => pool.close())
const s = DEFAULT_SETTINGS

describe('win probability', () => {
  it('counts half a pawn for more when the game is level', () => {
    const drop = (cp: number) => winPct({ cp }) - winPct({ cp: cp - 50 })
    expect(winPct({ cp: 0 })).toBe(50)
    expect(drop(0)).toBeGreaterThan(2 * drop(700))
    expect(winPct({ mate: -3 })).toBe(0)
  })
  it("shows scores from White's side", () => {
    const line = { uci: 'a7a6', pv: [] }
    const [white, black] = ['w', 'b'].map((c) => `8/8/8/8/8/8/8/K1k5 ${c} - -`)
    expect(whiteScore(white, { ...line, cp: 43 })).toMatchObject({ text: '+0.4' })
    expect(whiteScore(black, { ...line, cp: 150 }).text).toBe('-1.5')
    expect(whiteScore(black, { ...line, cp: 150 }).win).toBeLessThan(50)
    expect(whiteScore(black, { ...line, mate: 3 })).toEqual({ win: 0, text: '-M3' })
    expect(whiteScore(white, { ...line, cp: -2 }).text).toBe('0.0')
    // Fool's mate: White is checkmated.
    expect(whiteScore('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq -').win).toBe(0)
  })
  it('reads engine output and skips bounds', () => {
    expect(parseInfo('info depth 9 multipv 2 score cp -31 nodes 5 pv e7e5 g1f3')).toMatchObject({ index: 2, cp: -31, uci: 'e7e5' })
    expect(parseInfo('info depth 9 score cp 31 lowerbound pv e2e4')).toBeNull()
  })
})

describe('small slips', () => {
  const g = game('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6')
  // Every move of yours is a little worse than the best one, by the given amounts.
  const fake = (scores: number[]): Search => async (key, o) => {
    const n = g.keys.indexOf(key) / 2
    const before = n ? scores[n - 1] : 0
    return [o.only ? { uci: o.only, cp: scores[n], pv: [o.only] } : { uci: 'a2a3', cp: before, pv: ['a2a3'] }]
  }
  it('never blames a fine move for how they add up, and looks on for a real mistake', async () => {
    expect(await findMistake(fake([-25, -70, -95, -125, -160]), g, s)).toBeNull()
    expect(await findMistake(fake([-25, -70, -95, -125, -300]), g, s)).toMatchObject({ kind: 'mistake', san: 'd3' })
  })
  it("doesn't call a game clean when Stockfish gives no answer", async () => {
    await expect(findMistake(async () => [], g, s)).rejects.toThrow(NoAnswer)
  })
  it('ignores slips that leave you fine', async () => {
    expect(await findMistake(fake([-10, -20, -30, -35, -40]), g, s)).toBeNull()
  })
})

describe('with real Stockfish', () => {
  it('flags 5...Nxd5 in the Two Knights and recommends a move that holds', async () => {
    const g = game('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. Nxf7 Kxf7', { color: 'b' })
    const m = await findMistake(pool.search, g, s)
    expect(m).toMatchObject({ san: 'Nxd5', ply: 9, kind: 'mistake' })
    expect(m!.punish[0]).toBe('Nxd5')
    const c = await chooseMove(pool.search, m!.key, new Map(), [], s, m!.uci)
    expect([c!.san, ...c!.accepted]).toContain('Na5')
  })

  it('leaves a sound opening alone', async () => {
    const g = game('1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 5. Ng3 Bg6 6. h4 h6 7. Nf3 Nd7', { color: 'w' })
    expect(await findMistake(pool.search, g, s)).toBeNull()
  })

  it('stops looking after the opening', async () => {
    const g = game('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5', { color: 'b' })
    expect(await findMistake(pool.search, g, { ...s, openingMoves: 4 })).toBeNull()
  })

  it('prefers a good move you already play over the engine favorite', async () => {
    const g = game('1. e4 e5')
    const engine = await chooseMove(pool.search, g.keys[0], new Map(), [], s)
    const other = engine!.accepted[0]
    expect(other).toBeTruthy()
    const mine = await chooseMove(pool.search, g.keys[0], new Map([[other, 3]]), [], s)
    expect(mine).toMatchObject({ uci: other, source: 'played' })
    const strong = await chooseMove(pool.search, g.keys[0], new Map(), [{ uci: other, san: '', games: 9 }], s)
    expect(strong).toMatchObject({ uci: other, source: 'popular' })
  })
})
