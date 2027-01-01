import { useEffect, useState } from 'react'
import { whiteScore, type WhiteScore } from '../core/analyze'
import type { Color, Live } from '../core/types'
import { store } from '../services/store'

/** Let quick play pass by before spending time on a deeper look. */
const SETTLE = 500

/**
 * Stockfish's view of a position. The light part grows as White does better. Give it live
 * analysis (null until there is some) to follow that instead of searching by itself.
 */
export function EvalBar({ position, color, live }: { position: string; color: Color; live?: Live | null }) {
  const [score, setScore] = useState<WhiteScore | null>(null)

  const follows = live !== undefined
  useEffect(() => {
    if (live) setScore(whiteScore(live.key, live.lines[0]))
  }, [live])

  useEffect(() => {
    if (follows) return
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
  }, [position, follows])

  const white = score?.win ?? 50
  return (
    <div className={`eval ${color === 'b' ? 'flipped' : ''}`} role="img"
      aria-label={score ? `Evaluation ${score.text}, White's win chance ${Math.round(white)}%` : 'Evaluating'}>
      <i style={{ height: `${white}%` }} />
      {score && <b className={white >= 50 ? 'light' : 'dark'}>{score.text}</b>}
    </div>
  )
}
