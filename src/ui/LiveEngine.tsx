import { useEffect, useState, useSyncExternalStore } from 'react'
import { TOLERANCE, whiteScore, type Judgement } from '../core/analyze'
import { numbered, play, toSan } from '../core/position'
import type { Live } from '../core/types'
import { store } from '../services/store'
import type { Arrow } from './Board'

const onSight = (tell: () => void) => {
  document.addEventListener('visibilitychange', tell)
  return () => document.removeEventListener('visibilitychange', tell)
}

/** Stockfish's best line for the board: its move, the reply to it, and the move after that. */
export const lineArrows = (live: Live | null): Arrow[] =>
  (live?.lines[0]?.pv ?? []).slice(0, 3).map((uci, i) => ({ uci, tone: (['best', 'reply', 'then'] as const)[i] }))

/**
 * Stockfish's analysis of a position, looking deeper for as long as you stay on it. Null
 * until there is some. It rests while the app is out of sight.
 */
export function useLive(key: string, on: boolean): Live | null {
  const [live, setLive] = useState<Live | null>(null)
  const inSight = useSyncExternalStore(onSight, () => !document.hidden)
  useEffect(() => (on && inSight ? store.live(key, setLive) : undefined), [key, on, inSight])
  return on && live?.key === key ? live : null
}

/** The best moves, with how play may go on. Tap one to play it. */
export function LiveLines({ position, ply, live, onPick }: {
  position: string
  ply: number
  live: Live | null
  onPick: (uci: string) => void
}) {
  if (live && !live.lines.length) return <p className="muted live-lines">The game is over.</p>
  if (!live) return <p className="muted live-lines">Thinking…</p>
  return (
    <ol className="plain live-lines" aria-label="Stockfish's best moves">
      {live.lines.map((l) => {
        const [first, ...rest] = toSan(position, l.pv)
        return first && (
          <li key={l.uci}>
            <b>{whiteScore(position, l).text}</b>
            <button className="link" onClick={() => onPick(l.uci)}>{first}</button>
            <span className="muted small">{numbered(rest, ply + 1)}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** How good a move you just played is, kept up to date by the live analysis, with a way to take it back. */
export function MoveCheck({ position, uci, san, check, takeBack }: {
  position: string
  uci: string
  san: string
  check: boolean
  takeBack: () => void
}) {
  const id = `${position}|${uci}`
  const [found, setFound] = useState<{ id: string; j: Judgement | null } | null>(null)
  useEffect(() => {
    if (!check) return
    let current = true
    const done = (j: Judgement | null) => current && setFound({ id, j })
    void store.judge(position, uci).then(done, () => done(null))
    return () => {
      current = false
    }
  }, [id, position, uci, check])

  const deeper = check ? store.liveJudgement(position, uci) : null
  const ready = check && (!!deeper || found?.id === id)
  const j = deeper ?? (ready ? found!.j : null)
  const tone = !j || (j.loss >= TOLERANCE && j.loss < store.settings.threshold) ? '' : j.loss < TOLERANCE ? 'good' : 'bad'
  const better = j && j.loss >= TOLERANCE ? play(position, j.best.uci)?.san : undefined
  const text = !check ? '' : !ready ? 'Checking…' : !j ? 'Could not check'
    : tone === 'good' ? 'Good move' : tone ? 'Mistake' : 'Slightly worse'
  return (
    <div className={`verdict move-check ${tone}`}>
      <p aria-live="polite">
        <strong>{san}</strong> {text}
        {j && better && <small>−{Math.round(j.loss)}% win chance. Better: {better}</small>}
      </p>
      <button className="quiet" onClick={takeBack}>Take back</button>
    </div>
  )
}
