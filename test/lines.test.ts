import { expect, it } from 'vitest'
import ranks from '../src/data/ranks.json'
import { covers, development, findOpenings, fullLength, groupLines, lineId, mostPlayed, pinnedFirst, setAt, setBy, togglePin, opensLine } from '../src/core/lines'
import { nameOpening, play, START } from '../src/core/position'
import type { BuiltLine, Color } from '../src/core/types'
import starts from '../src/data/starts.json'

const names = Object.keys(starts)
const after = (...sans: string[]) => sans.reduce((k, s) => play(k, s)!.key, START)
function line(color: Color, opening: keyof typeof starts, moves: string): BuiltLine {
  const lead = starts[opening].split(' ')
  const l = { color, opening, start: lead.length, sans: [...lead, ...moves.split(' ')] }
  return { ...l, id: lineId(l), createdAt: 0, before: {} }
}
const falkbeer = line('w', 'Vienna Game', 'Nf6 f4 d5 fxe5 Nxe4 Nf3 Be7 d4')
const classical = line('w', 'Vienna Game', 'Nc6 f4 exf4 Nf3 g5 d4 g4 Bc4')
const caro = line('b', 'Caro-Kann Defense', 'd4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6')

it('sets only the moves after the opening, for both sides', () => {
  expect(setBy(falkbeer).map((m) => `${m.yours ? 'me' : 'them'} ${m.san}`)).toEqual(
    ['them Nf6', 'me f4', 'them d5', 'me fxe5', 'them Nxe4', 'me Nf3', 'them Be7', 'me d4'])
  const lines = [falkbeer, classical, caro]
  for (const book of [START, after('e4'), after('e4', 'e5')]) expect(setAt(lines, 'w', book)).toEqual([])
  for (const book of [START, after('e4')]) expect(setAt(lines, 'b', book)).toEqual([])
})

it('offers every reply your lines have, with one answer to each, and keeps colors apart', () => {
  const lines = [falkbeer, classical, caro]
  expect(setAt(lines, 'w', after('e4', 'e5', 'Nc3')).map((m) => m.san)).toEqual(['Nf6', 'Nc6'])
  expect(setAt(lines, 'w', after('e4', 'e5', 'Nc3', 'Nc6')).map((m) => m.san)).toEqual(['f4'])
  expect(setAt(lines, 'b', after('e4', 'e5', 'Nc3'))).toEqual([])
  expect(setAt(lines, 'b', after('e4', 'c6')).map((m) => m.san)).toEqual(['d4'])
  expect(setAt([classical], 'w', after('e4', 'e5', 'Nc3')).map((m) => m.san)).toEqual(['Nc6'])
})

it('runs to your 6th move with either color', () => {
  expect([falkbeer, classical].map((l) => l.sans.length)).toEqual([fullLength('w', 6), fullLength('w', 6)])
  expect(caro.sans.length).toBe(fullLength('b', 6))
})

it('groups lines by the opening they start from', () => {
  expect(groupLines([falkbeer, caro, classical]).map((g) => [g.color, g.opening, g.lines.length])).toEqual(
    [['w', 'Vienna Game', 2], ['b', 'Caro-Kann Defense', 1]])
})

it('has legal moves to every opening it offers, ending in that opening', () => {
  for (const [name, moves] of Object.entries(starts)) {
    const keys = [START]
    for (const san of moves.split(' ')) keys.push(play(keys.at(-1)!, san)!.key)
    expect(keys.length - 1).toBeLessThanOrEqual(10)
    if (name !== 'London System') expect(nameOpening(keys).opening).toBe(name)
  }
  // Every main opening is ranked, and nothing else
  expect([...ranks].sort()).toEqual(names.filter((n) => !n.includes(':')).sort())
})

it('finds openings however they are typed', () => {
  expect(findOpenings(names, 'karo cann')[0]).toBe('Caro-Kann Defense')
  expect(findOpenings(names, 'najdorf')[0]).toBe('Sicilian Defense: Najdorf Variation')
  expect(findOpenings(names, 'vienna')[0]).toBe('Vienna Game')
  expect(findOpenings(names, 'caro advance')[0]).toMatch(/^Caro-Kann Defense: Advance/)
  expect(findOpenings(names, 'grunfeld')[0]).toBe('Grünfeld Defense')
  expect(findOpenings(names, 'kings gambit')[0]).toBe("King's Gambit")
  expect(findOpenings(names, 'zzz')).toEqual([])
  expect(findOpenings(names, ' ')).toEqual([])
})

it('knows a longer line from a different one', () => {
  const longer = { ...falkbeer, sans: [...falkbeer.sans, 'O-O', 'Bd3'] }
  expect([covers(longer, falkbeer), covers(falkbeer, falkbeer), covers(falkbeer, longer), covers(classical, falkbeer)]).toEqual([true, true, false, false])
})

it('tells how far development has got', () => {
  const italian = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Ke7')
  expect(development(START, 'w')).toEqual({ king: 'waiting', home: 4 })
  expect(development(italian, 'w')).toEqual({ king: 'castled', home: 2 })
  expect(development(italian, 'b')).toEqual({ king: 'stuck', home: 2 })
})

it('puts openings you reach most in your games first', () => {
  const line = (color: 'w' | 'b', opening: string, start: number, sans: string[]) => ({ id: opening, color, opening, start, sans, createdAt: 1, before: {} })
  const groups = groupLines([line('w', 'Italian Game', 2, ['e4', 'e5', 'Nf3']), line('b', 'Caro-Kann Defense', 2, ['e4', 'c6', 'd4', 'd5']), line('w', 'Queen\'s Gambit', 3, ['d4', 'd5', 'c4', 'e6'])])
  const keyOf = (sans: string[]) => sans.reduce((key, san) => play(key, san)!.key, START)
  const caro = { color: 'b' as const, keys: [keyOf(['e4', 'c6'])] }
  const gambit = { color: 'w' as const, keys: [keyOf(['d4', 'd5', 'c4'])] }
  // Reached as the other color doesn't count
  const other = { color: 'b' as const, keys: gambit.keys }
  expect(mostPlayed(groups, [gambit, caro, caro, other, other]).map((g) => g.opening)).toEqual(['Caro-Kann Defense', "Queen's Gambit", 'Italian Game'])
})

it('keeps pinned openings first, with or without lines', () => {
  const groups = groupLines([{ id: '1', color: 'w', opening: 'Italian Game', start: 2, sans: ['e4', 'e5', 'Nf3'], createdAt: 1, before: {} }, { id: '2', color: 'w', opening: 'Vienna Game', start: 3, sans: ['e4', 'e5', 'Nc3', 'Nf6', 'f4'], createdAt: 1, before: {} }])
  const caro = { color: 'w' as const, opening: 'Caro-Kann Defense', lead: ['e4', 'c6'] }
  const vienna = { color: 'w' as const, opening: 'Vienna Game', lead: ['e4', 'e5', 'Nc3'] }
  const pins = togglePin(togglePin([], caro), vienna)
  expect(pinnedFirst(groups, pins).map((g) => `${g.opening} ${g.lines.length}`)).toEqual(['Caro-Kann Defense 0', 'Vienna Game 1', 'Italian Game 1'])
  expect(togglePin(pins, { ...caro })).toEqual([vienna])
  // The same opening as the other color is another pin
  expect(togglePin(pins, { ...caro, color: 'b' })).toHaveLength(3)
})

it('knows the moves that open a line, which are yours without being set', () => {
  const line = { id: 'v', color: 'w' as const, opening: 'Vienna Game', start: 3, sans: ['e4', 'e5', 'Nc3', 'Nf6', 'f4'], createdAt: 1, before: {} }
  const at = (...sans: string[]) => sans.reduce((k, san) => play(k, san)!.key, START)
  const opens = (key: string, uci: string, color: 'w' | 'b' = 'w') => opensLine([line], color, key, uci)
  expect([opens(START, 'e2e4'), opens(at('e4', 'e5'), 'b1c3')]).toEqual([true, true])
  // Another move, the opponent's, the other color's, and one the line sets
  expect([opens(at('e4', 'e5'), 'g1f3'), opens(at('e4'), 'e7e5'), opens(START, 'e2e4', 'b'), opens(at('e4', 'e5', 'Nc3', 'Nf6'), 'f2f4')]).toEqual([false, false, false, false])
})
