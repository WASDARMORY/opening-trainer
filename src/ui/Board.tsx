import { Chess, type Square } from 'chess.js'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Chessboard } from 'react-chessboard'
import { fenOf, play } from '../core/position'
import type { Color, Live } from '../core/types'
import { EvalBar } from './EvalBar'

export interface Arrow {
  uci: string
  tone: keyof typeof TONES
}

interface Props {
  position: string
  /** The side you play, at the bottom unless the board is flipped. */
  color: Color
  flipped: boolean
  /** Called with a legal move in UCI. Leave out for a board you can only look at. */
  onMove?: (uci: string) => void
  last?: string
  arrows?: Arrow[]
  /** Position the eval bar describes, if not the one shown. Null hides the bar. */
  evalAt?: string | null
  /** Live analysis for the eval bar to follow. */
  live?: Live | null
}

/** The line Stockfish likes best fades as it goes on. */
const TONES = { good: '#2f9e5b', bad: '#d4483b', best: '#2f9e5b', reply: 'rgb(70 80 95 / .6)', then: 'rgb(47 158 91 / .5)' }

export function Board({ position, color, flipped, onMove, last, arrows = [], evalAt = position, live }: Props) {
  const bottom: Color = (color === 'w') === flipped ? 'b' : 'w'
  const [picked, setPicked] = useState<string | null>(null)
  useEffect(() => setPicked(null), [position, onMove === undefined])

  const targets = useMemo(() => {
    if (!picked) return []
    return new Chess(fenOf(position)).moves({ square: picked as Square, verbose: true }).map((m) => ({ to: m.to as string, takes: !!m.captured }))
  }, [picked, position])

  const tryMove = (from: string, to: string): boolean => {
    if (!onMove) return false
    // Openings almost never need anything but a queen.
    const move = play(position, from + to) ?? play(position, `${from}${to}q`)
    if (!move) return false
    setPicked(null)
    onMove(move.uci)
    return true
  }

  const turn = position.split(' ')[1]

  const styles: Record<string, CSSProperties> = {}
  if (last) for (const sq of [last.slice(0, 2), last.slice(2, 4)]) styles[sq] = { background: 'var(--sq-last)' }
  if (picked) styles[picked] = { background: 'var(--sq-picked)', boxShadow: 'inset 0 0 0 3px var(--sq-edge)' }
  // A dot on squares the piece can move to, a ring around pieces it can take.
  for (const { to, takes } of targets)
    styles[to] = {
      ...styles[to],
      backgroundImage: takes
        ? 'radial-gradient(circle closest-side, transparent 78%, var(--sq-dot) 81% 97%, transparent 100%)'
        : 'radial-gradient(circle closest-side, var(--sq-dot) 32%, transparent 36%)',
    }

  return (
    <div className={`board ${evalAt ? 'with-eval' : ''}`}>
      {evalAt && <EvalBar position={evalAt} color={bottom} live={live} />}
      <div className="squares">
      <Chessboard
        options={{
          position: fenOf(position),
          boardOrientation: bottom === 'w' ? 'white' : 'black',
          allowDragging: !!onMove,
          canDragPiece: ({ piece }) => piece.pieceType[0] === turn,
          // Fingers wobble. Without some slack, most taps on a phone would count as drags.
          dragActivationDistance: 8,
          onPieceDrag: ({ square }) => setPicked(square),
          allowDrawingArrows: false,
          animationDurationInMs: 180,
          // The library's 'hidden' still lets the browser scroll the squares out of place.
          boardStyle: { overflow: 'clip' },
          darkSquareStyle: { backgroundColor: 'var(--sq-dark)' },
          lightSquareStyle: { backgroundColor: 'var(--sq-light)' },
          darkSquareNotationStyle: { color: 'var(--sq-light)', fontSize: 10 },
          lightSquareNotationStyle: { color: 'var(--sq-dark)', fontSize: 10 },
          squareStyles: styles,
          arrows: arrows.map((a) => ({
            startSquare: a.uci.slice(0, 2), endSquare: a.uci.slice(2, 4), color: TONES[a.tone],
          })),
          onPieceDrop: ({ sourceSquare, targetSquare }) => !!targetSquare && tryMove(sourceSquare, targetSquare),
          onSquareClick: ({ square }) => {
            if (!onMove) return
            if (picked && targets.some((t) => t.to === square)) return void tryMove(picked, square)
            const piece = new Chess(fenOf(position)).get(square as Square)
            const movable = piece && piece.color === turn && square !== picked
            setPicked(movable ? square : null)
          },
        }}
      />
      </div>
    </div>
  )
}
