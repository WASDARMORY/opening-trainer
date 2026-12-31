import { useEffect, useState } from 'react'
import { whiteScore, type WhiteScore } from '../core/analyze'
import type { Color } from '../core/types'
import { store } from '../services/store'

/** Let quick play pass by before spending time on a deeper look. */
const SETTLE = 500

/** Stockfish's view of a position. The light part grows as White does better. */
export function EvalBar({ position, color }: { position: string; color: Color }) {
  const [score, setScore] = useState<WhiteScore | null>(null)

  useEffect(() => {
    let current = true
    const look = async (depth: number) => {
      const [line] = await store.search(position, { depth, urgent: depth === store.settings.quickDepth })
      if (current) setScore(whiteScore(position, line))
    }
    // The last score stays up until the new one arrives, so the bar moves smoothly.
    void look(store.settings.quickDepth).catch(() => current && setScore(null))
    const timer = setTimeout(() => void look(store.settings.deepDepth).catch(() => {}), SETTLE)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [position])

  const white = score?.win ?? 50
  return (
    <div className={`eval ${color === 'b' ? 'flipped' : ''}`} role="img"
      aria-label={score ? `Evaluation ${score.text}, White's win chance ${Math.round(white)}%` : 'Evaluating'}>
      <i style={{ height: `${white}%` }} />
      {score && <b className={white >= 50 ? 'light' : 'dark'}>{score.text}</b>}
    </div>
  )
}
