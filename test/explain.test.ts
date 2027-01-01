import { afterAll, describe, expect, it } from 'vitest'
import { winPct } from '../src/core/analyze'
import { explain } from '../src/core/explain'
import { play } from '../src/core/position'
import { nodePool } from './engine-node'
import { game } from './helpers'

const pool = nodePool(3)
afterAll(() => pool.close())

/** Explains the last move of a game, against a better one, using real Stockfish. */
async function why(moves: string, better: string) {
  const g = game(moves)
  const ply = g.ucis.length - 1
  const key = g.keys[ply]
  if (!play(key, better)) throw new Error(`${better} is not legal after ${g.sans.join(' ')}`)
  const color = ply % 2 ? 'b' : 'w'
  const only = (uci: string) => pool.search(key, { depth: 18, only: uci })
  const [[bad], [good]] = await Promise.all([only(g.ucis[ply]), only(play(key, better)!.uci)])
  const r = explain({
    key, ply, color, bad: bad.pv, good: good.pv, after: winPct(bad),
    mateIn: bad.mate !== undefined && bad.mate < 0 ? -bad.mate : undefined,
  })
  return { ...r, text: r.facts.join(' ') }
}

const CASES: Record<string, [string, string, RegExp]> = {
  'Fried Liver': ['1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5', 'Na5', /no longer castle/],
  "Scholar's mate": ['1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6', 'g6', /4\. Qxf7# is checkmate/],
  Damiano: ['1. e4 e5 2. Nf3 f6 3. Nxe5 fxe5', 'Qe7', /4\. Qh5\+ attacks your king on e8 and your pawn on e5 at once/],
  'loose pawn': ['1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Qxd4 Nc6 5. Qd1 Nf6 6. Bg5', 'Nc3', /Your pawn on e4 has no defender, and 6\.\.\. Nxe4 takes it/],
  'hung knight': ['1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5', 'O-O', /4\.\.\. Qg5 attacks|lost/],
  'hung queen': ['1. e4 d5 2. exd5 Qxd5 3. Nc3 Qe5+ 4. Be2 Qxh2', 'c6', /lost|takes it/],
  'quiet slip': ['1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 5. d3 d6 6. Kh1', 'c3', /^Instead, c3 covers d4\.$/],
}

describe('explanations, with real Stockfish', () => {
  it.concurrent.each(Object.entries(CASES))('%s', async (_, [moves, better, expected]) => {
    const r = await why(moves, better)
    expect(r.text).toMatch(expected)
    expect(r.line.length).toBeGreaterThan(0)
  })
})

describe('material claims', () => {
  const at = (moves: string) => { const g = game(moves); return { key: g.keys.at(-1)!, ply: g.ucis.length } }
  it('claims nothing lost while pieces are still being traded', () => {
    const { key, ply } = at('1. e4 d5')
    const r = explain({ key, ply, color: 'w', bad: ['b1c3', 'd5e4', 'c3e4'], good: ['e4d5', 'd8d5'], after: 48 })
    expect(r.facts).toEqual(['Instead, exd5 takes the pawn on d5.'])
  })
  it('does not call an ordinary trade a hanging piece', () => {
    const { key, ply } = at('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6')
    const r = explain({ key, ply, color: 'w', bad: ['b5c6', 'd7c6', 'e1g1', 'f8d6'], good: ['b5a4', 'g8f6', 'e1g1', 'f8e7'], after: 48 })
    expect(r.facts).toEqual(['Instead, Ba4 gets your bishop away from the pawn on a6.'])
  })
  it('names a defended piece taken by something cheaper', () => {
    const { key, ply } = at('1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5')
    const r = explain({ key, ply, color: 'b', bad: ['f6e4', 'g5d8', 'f8b4', 'd8g5'], good: ['f8e7', 'e2e3'], after: 8 })
    expect(r.facts[0]).toBe('5. Bxd8 takes your queen with a bishop.')
  })
  it('counts a knight for a bishop as even, and names the piece that went first', () => {
    const { key, ply } = at('1. d4 Nf6 2. c4 g6 3. Nc3')
    const bad = ['f8h6', 'c1h6', 'd7d5', 'c4d5', 'f6d5', 'e2e4', 'd5c3', 'b2c3', 'c7c5', 'g1f3']
    const r = explain({ key, ply, color: 'b', bad, good: ['f8g7', 'e2e4', 'd7d6', 'g1f3'], after: 8 })
    expect(r.facts).toContain('After 7. bxc3, you have lost a bishop.')
  })
  it('does not count a queen that is about to be won back (Elephant Trap)', () => {
    const { key, ply } = at('1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Nbd7 5. cxd5 exd5')
    const bad = ['c3d5', 'f6d5', 'g5d8', 'f8b4', 'd1d2', 'e8d8', 'e2e3', 'h8e8', 'g1f3', 'b4d2', 'e1d2']
    const r = explain({ key, ply, color: 'w', bad, good: ['e2e3', 'c7c6', 'f1d3', 'f8d6'], after: 14 })
    expect(r.facts.join(' ')).not.toContain('gives up')
  })
  it('never calls a sacrifice by the opponent a loss for you', () => {
    const { key, ply } = at('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5')
    const bad = ['f6d5', 'g5f7', 'e8f7', 'd1f3', 'f7e6', 'b1c3', 'c6b4', 'e1g1', 'c7c6', 'd2d4']
    const good = ['c6a5', 'c4b5', 'c7c6', 'd5c6', 'b7c6', 'b5d3', 'f6d5', 'g5f3']
    const r = explain({ key, ply, color: 'b', bad, good, after: 39 })
    expect(r.facts.join(' ')).toContain('Your opponent gives up a knight for a pawn')
    // The queen on d8 still defends d5, so 7. Qf3+ is not a clean double attack.
    expect(r.facts.join(' ')).not.toContain('at once')
    expect(r.facts.join(' ')).toContain('After 6... Kxf7, you can no longer castle.')
    expect(r.facts.join(' ')).not.toContain('you have lost')
  })
})

/** Prints every explanation for reading through: SHOW=1 npx vitest run test/explain.test.ts */
const EXTRA: [string, string][] = [
  ['1. d4 Nf6 2. c4 e5 3. dxe5 Ng4 4. Bf4 Nc6 5. Nf3 Bb4+ 6. Nbd2 Qe7 7. a3 Ngxe5 8. axb4', 'e3'],
  ['1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1', 'dxe5'],
  ['1. d4 d5 2. Bf4 c5 3. e3 Qb6 4. Nc3 Qxb2', 'Nf6'],
  ['1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Nbd7 5. cxd5 exd5 6. Nxd5', 'e3'],
  ['1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Bc4 Bb4+ 5. c3 dxc3 6. bxc3 Ba5 7. O-O Nge7 8. Ng5 h6', 'O-O'],
  ['1. e4 g6 2. d4 Bg7 3. Nf3 d6 4. Bc4 Nd7 5. Bxf7+ Kxf7', 'Kf8'],
  ['1. e4 e6 2. d4 d5 3. Nc3 Bb4 4. Bd3 dxe4 5. Bxe4 Nf6 6. Qf3 Qxd4', 'Nxe4'],
  ['1. d4 d5 2. c4 dxc4 3. e3 b5 4. a4 c6 5. axb5 cxb5', 'Bd7'],
  ['1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 e5 5. Nxc6', 'Nb5'],
]
it.runIf(process.env.SHOW)('prints explanations', async () => {
  const cases = [...Object.values(CASES).map(([m, b]) => [m, b]), ...EXTRA]
  const out = await Promise.all(cases.map(async ([m, b]) => `${m}\n   ${(await why(m, b)).facts.join('\n   ') || '(nothing)'}`))
  process.stdout.write(out.join('\n') + '\n')
})
