import { useEffect, useMemo, useRef, useState } from 'react'
import { defaultPieces } from 'react-chessboard'
import { play, START } from '../core/position'
import type { Color } from '../core/types'

const DARK = Array.from({ length: 64 }, (_, i) => [i % 8, Math.floor(i / 8)]).filter(([x, y]) => (x + y) % 2)
  .map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('')

/** The pieces every small board draws from, so each is on the page only once. */
export const PieceShapes = () => (
  <svg className="shapes" aria-hidden="true">
    {Object.entries(defaultPieces).map(([name, Piece]) => <symbol key={name} id={`piece-${name}`} viewBox="0 0 45 45"><Piece /></symbol>)}
  </svg>
)

/** A small picture of the position some moves lead to, from the side you play. Drawn once it is near the screen. */
export function MiniBoard({ sans, color }: { sans: string[]; color: Color }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const watch = new IntersectionObserver((seen) => {
      if (!seen.some((e) => e.isIntersecting)) return
      setNear(true)
      watch.disconnect()
    }, { rootMargin: '600px' })
    watch.observe(ref.current!)
    return () => watch.disconnect()
  }, [])
  return <span ref={ref} className="mini" aria-hidden="true">{near && <Position line={sans.join(' ')} color={color} />}</span>
}

function Position({ line, color }: { line: string; color: Color }) {
  const { pieces, last } = useMemo(() => {
    let key = START
    let last = ''
    for (const san of line.split(' ').filter(Boolean)) {
      const m = play(key, san)
      if (!m) break
      key = m.key
      last = m.uci
    }
    const pieces = key.split(' ')[0].split('/').flatMap((row, y) => {
      let x = 0
      return [...row].flatMap((c) => {
        if (c >= '1' && c <= '8') return (x += Number(c)), []
        return [{ x: x++, y, name: (c === c.toUpperCase() ? 'w' : 'b') + c.toUpperCase() }]
      })
    })
    return { pieces, last }
  }, [line])
  const at = (x: number, y: number) => (color === 'w' ? { x, y } : { x: 7 - x, y: 7 - y })
  const squares = last ? [last.slice(0, 2), last.slice(2, 4)] : []
  return (
    <svg viewBox="0 0 8 8">
      <path className="dark" d={DARK} />
      {squares.map((sq) => <rect key={sq} className="last" width="1" height="1" {...at(sq.charCodeAt(0) - 97, 8 - Number(sq[1]))} />)}
      {pieces.map((p) => <use key={`${p.x}${p.y}`} href={`#piece-${p.name}`} width="1" height="1" {...at(p.x, p.y)} />)}
    </svg>
  )
}
