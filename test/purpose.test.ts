import { Chess } from 'chess.js'
import { expect, it } from 'vitest'
import { keyOf } from '../src/core/position'
import { purpose } from '../src/core/purpose'

/** What the last move of a game does. */
const last = (pgn: string) => {
  const c = new Chess()
  c.loadPgn(pgn)
  const m = c.undo()!
  return purpose(keyOf(c.fen()), m.lan)
}

it.each([
  ['1. e4', 'e4 takes space in the center and opens the way for your bishop on f1.'],
  ['1. e4 e5 2. Nf3', 'Nf3 attacks the pawn on e5 and develops your knight.'],
  ['1. e4 e5 2. Nf3 Nc6', 'Nc6 defends your pawn on e5 and develops your knight.'],
  ['1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5', 'Na5 gets your knight away from the pawn on d5 and attacks the bishop on c4.'],
  ['1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O', 'O-O moves your king away from the center.'],
  ['1. e4 c5 2. c3', 'c3 covers d4.'],
  ['1. e4 d5 2. exd5 Qxd5 3. Nc3', 'Nc3 attacks the queen on d5 and develops your knight.'],
  ['1. e4 e5 2. Nf3 f6 3. Nxe5', 'Nxe5 takes the pawn on e5.'],
  ['1. e4 e5 2. Qh5 Nf6 3. Qxe5+', 'Qxe5+ takes the undefended pawn on e5 and gets your queen away from the knight on f6.'],
  ['1. f3 e5 2. g4 Qh4#', 'Qh4# is checkmate.'],
  ['1. e4 e5 2. f4 exf4', 'exf4 takes the undefended pawn on f4.'],
  ['1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6', 'a6 covers b5.'],
  ['1. a3', 'a3 covers b4.'],
  ['1. h3', 'h3 covers g4.'],
  ['1. Nc3 a6 2. Rb1', ''],
])('%s', (pgn, says) => expect(last(pgn)).toBe(says))

/** Each claim is checked again from scratch, over many random positions. */
it('only says what is true on the board', () => {
  let x = 11
  const rnd = (n: number) => (x = (x * 48271) % 2147483647) % n
  const seen = new Set<string>()
  for (let game = 0; game < 60; game++) {
    const c = new Chess()
    for (let ply = 0; ply < 24 && !c.isGameOver(); ply++) {
      const all = c.moves({ verbose: true })
      const m = all[rnd(all.length)]
      const before = new Chess(c.fen())
      const text = purpose(keyOf(c.fen()), m.lan)
      c.move(m.san)
      const them = m.color === 'w' ? 'b' : 'w'
      const on = (kind: RegExp) => kind.exec(text)?.[1] as 'a1' | undefined
      const attacked = on(/attacks the \w+ on (\w\d)/)
      if (attacked) {
        seen.add('attacks')
        expect(c.get(attacked)?.color).toBe(them)
        expect(c.attackers(attacked, m.color)).toContain(m.to)
      }
      const defended = on(/defends your \w+ on (\w\d)/)
      if (defended) {
        seen.add('defends')
        expect(c.get(defended)?.color).toBe(m.color)
        expect(before.attackers(defended, m.color)).toEqual([])
        expect(c.attackers(defended, m.color)).toContain(m.to)
      }
      const fled = on(/away from the \w+ on (\w\d)/)
      if (fled) {
        seen.add('flees')
        expect(before.attackers(m.from, them)).toContain(fled)
        expect(c.attackers(m.to, them)).toEqual([])
      }
      const covered = on(/covers (\w\d)/)
      if (covered) {
        seen.add('covers')
        expect(c.attackers(covered, m.color)).toContain(m.to)
      }
      const pressed = on(/pressure on the \w+ on (\w\d)/)
      if (pressed) {
        seen.add('presses')
        expect(c.get(pressed)?.color).toBe(them)
        expect(c.attackers(pressed, m.color)).toContain(m.to)
      }
      if (text.includes('undefended')) {
        seen.add('free')
        // Nothing can take back.
        expect(c.moves({ verbose: true }).filter((r) => r.to === m.to)).toEqual([])
      }
      expect(text.includes('check')).toBe(/[+#]$/.test(m.san) && /check/.test(text))
    }
  }
  expect([...seen].sort()).toEqual(['attacks', 'covers', 'defends', 'flees', 'free', 'presses'])
})
