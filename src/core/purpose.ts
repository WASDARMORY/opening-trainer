import { Chess, type Color as Side, type Move, type PieceSymbol, type Square } from 'chess.js'
import { fenOf } from './position'

/**
 * What a move does, in one sentence. Like the explanations of mistakes, it only says
 * what can be seen on the board: it never claims to know why a move is best.
 */

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }
const NAME: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }
const HOME: Record<string, PieceSymbol> = {
  b1: 'n', g1: 'n', c1: 'b', f1: 'b', b8: 'n', g8: 'n', c8: 'b', f8: 'b',
}
const CENTER = ['d4', 'e4', 'd5', 'e5']

const pieces = (c: Chess, side: Side) => c.board().flat().filter((p) => p?.color === side).map((p) => p!)

const SQUARES = [...'abcdefgh'].flatMap((f) => [...'12345678'].map((r) => (f + r) as Square))

/** Whether a piece has any square to go to. */
const canMove = (c: Chess, from: Square, side: Side) =>
  SQUARES.some((to) => c.get(to)?.color !== side && c.attackers(to, side).includes(from))

/** Everything worth saying about a move, most telling first, each to follow the move's name. */
export function deeds(key: string, uci: string): { san: string; does: string[] } {
  const before = new Chess(fenOf(key))
  const after = new Chess(fenOf(key))
  let m: Move
  try {
    m = after.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  } catch {
    return { san: '', does: [] }
  }
  const me = m.color
  const them: Side = me === 'w' ? 'b' : 'w'
  const does: string[] = []

  if (m.san.endsWith('#')) return { san: m.san, does: ['is checkmate'] }
  if (m.promotion) return { san: m.san, does: [] }

  if (m.captured && !m.isEnPassant()) {
    const free = !before.attackers(m.to, them).length && !after.attackers(m.to, them).length
    does.push(`takes the ${free ? 'undefended ' : ''}${NAME[m.captured]} on ${m.to}`)
  }

  // A piece that could have been taken for nothing, or by something cheaper.
  const hunters = before.attackers(m.from, them)
  const cheaper = hunters.find((sq) => VALUE[before.get(sq)!.type] < VALUE[m.piece])
  const found = cheaper ?? (before.attackers(m.from, me).length ? undefined : hunters[0])
  // Capturing the attacker is not getting away from it.
  const hunter = found === m.to ? undefined : found
  if (hunter && m.piece !== 'k' && !after.attackers(m.to, them).length)
    does.push(`gets your ${NAME[m.piece]} away from the ${NAME[before.get(hunter)!.type]} on ${hunter}`)

  if (m.san.endsWith('+')) does.push('gives check')
  const fresh = pieces(after, them).filter((p) => p.type !== 'k' && p.square !== hunter && after.attackers(p.square, me).includes(m.to) && !before.attackers(p.square, me).length)
  const targets = fresh
    .filter((p) => VALUE[p.type] > VALUE[m.piece] || !after.attackers(p.square, them).length)
    .sort((a, b) => VALUE[b.type] - VALUE[a.type])
  // Attacking something means little if the attacker can simply be taken.
  const safe = !after.attackers(m.to, them).length || after.attackers(m.to, me).length > 0
  if (targets.length && safe) does.push(`attacks the ${NAME[targets[0].type]} on ${targets[0].square}`)

  const saved = pieces(after, me)
    .filter((p) => p.square !== m.to && p.type !== 'k' && after.attackers(p.square, them).length)
    .filter((p) => !before.attackers(p.square, me).length && after.attackers(p.square, me).includes(m.to))
    .sort((a, b) => VALUE[b.type] - VALUE[a.type])
  if (saved.length) does.push(`defends your ${NAME[saved[0].type]} on ${saved[0].square}`)

  if (m.isKingsideCastle() || m.isQueensideCastle()) does.push('moves your king away from the center')
  if (HOME[m.from] === m.piece) does.push(`develops your ${NAME[m.piece]}`)
  if (m.piece === 'p') {
    if (CENTER.includes(m.to) && !m.captured) does.push('takes space in the center')
    const bishops = (me === 'w' ? ['c1', 'f1'] : ['c8', 'f8']) as Square[]
    const freed = bishops.find((sq) => {
      const p = after.get(sq)
      return p?.type === 'b' && p.color === me && !canMove(before, sq, me) && canMove(after, sq, me)
    })
    if (freed) does.push(`opens the way for your bishop on ${freed}`)
    const covered = CENTER.find((sq) => after.attackers(sq as Square, me).includes(m.to))
    if (covered && !CENTER.includes(m.to)) does.push(`covers ${covered}`)
  }
  // Smaller things, only when there is nothing else to say.
  if (!does.length && safe && fresh.length) {
    const [p] = fresh.sort((a, b) => VALUE[b.type] - VALUE[a.type])
    does.push(`puts pressure on the ${NAME[p.type]} on ${p.square}`)
  }
  if (!does.length && m.piece === 'p') {
    const side = SQUARES.find((sq) => 'bg'.includes(sq[0]) && '45'.includes(sq[1]) && after.attackers(sq, me).includes(m.to))
    if (side) does.push(`covers ${side}`)
  }
  return { san: m.san, does }
}

export function purpose(key: string, uci: string): string {
  const { san, does } = deeds(key, uci)
  return does.length ? `${san} ${does.slice(0, 2).join(' and ')}.` : ''
}
