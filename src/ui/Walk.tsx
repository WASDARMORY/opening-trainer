import { useEffect, useState, type ReactNode } from 'react'
import type { Explanation } from '../core/explain'
import type { Model } from '../core/model'
import { numbered, play } from '../core/position'
import type { Color, Entry } from '../core/types'
import { useStore } from '../services/store'
import { Icon, IconButton } from './Icon'
import { plural } from './parts'

/** Time each move stays on the board while a line plays. */
const PACE = 1100

export interface Walk {
  sans: string[]
  ucis: string[]
  /** Positions along the way; the first is where it starts. */
  keys: string[]
  /** Moves played so far. */
  at: number
  /** Where the position in question is. Moves before it led there; later ones are the line. */
  home: number
  playing: boolean
  /** Pass true when the move there has only just been added. */
  go: (at: number, added?: boolean) => void
  toggle: () => void
}

/**
 * Steps the board through moves (UCI or SAN), by hand or by itself. A new id starts
 * again from home; more moves may be added under the same id.
 */
export function useWalk(id: string, start: string, moves: string[], home: number, from = home): Walk {
  const [state, setState] = useState({ id, at: from, playing: false })
  const now = state.id === id ? state : { id, at: from, playing: false }
  const keys = [start]
  const sans: string[] = []
  const ucis: string[] = []
  for (const m of moves) {
    const p = play(keys.at(-1)!, m)
    if (!p) break
    keys.push(p.key)
    sans.push(p.san)
    ucis.push(p.uci)
  }
  const at = Math.min(now.at, sans.length)
  const playing = now.playing && at < sans.length

  useEffect(() => {
    if (!playing) return
    // The first move comes quickly, so the button feels like it did something.
    const timer = setTimeout(() => setState({ id, at: at + 1, playing: true }), at === home ? 250 : PACE)
    return () => clearTimeout(timer)
  }, [id, at, home, playing])

  return {
    sans, ucis, keys, at, home, playing,
    go: (n, added) => setState({ id, at: Math.max(0, added ? n : Math.min(sans.length, n)), playing: false }),
    toggle: () =>
      setState(playing ? { id, at, playing: false } : { id, at: at < home || at === sans.length ? home : at, playing: true }),
  }
}

export interface Flip {
  flipped: boolean
  turn: () => void
}

/** Turns the board around. A new id, for another line or position, starts from your own side again. */
export function useFlip(id: string | number = ''): Flip {
  const [turned, setTurned] = useState<string | number | null>(null)
  const flipped = turned === id
  return { flipped, turn: () => setTurned(flipped ? null : id) }
}

/** Sits under the board: play and reset on the left when there is a line, flip, back and forward in the corner. */
export function WalkBar({ walk, flip: { flipped, turn }, play: label, children }: { walk: Walk; flip: Flip; play?: string; children?: ReactNode }) {
  const { at, home, sans, playing } = walk
  // The arrow keys step through the moves, unless a control on the page is using them.
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (!step || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if ((e.target as Element).closest?.('input, select, textarea, [role="radiogroup"]')) return
      const to = at + step
      if (to < 0 || to > sans.length) return
      e.preventDefault()
      walk.go(to)
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  })
  return (
    <div className="walkbar">
      {label && sans.length > home && (
        <button className="play" onClick={walk.toggle}>
          <Icon name={playing ? 'pause' : 'play'} /> {playing ? 'Pause' : label}
        </button>
      )}
      {at !== home && (
        <IconButton icon="reset" label="Reset to the position" className="lit" onClick={() => walk.go(home)} />
      )}
      <span className="prompt" aria-live="polite">{children}</span>
      <IconButton icon="flip" label="Flip board" className={flipped ? 'lit' : ''} pressed={flipped} onClick={turn} />
      <IconButton icon="back" label="Back" disabled={at === 0} onClick={() => walk.go(at - 1)} />
      <IconButton icon="forward" label="Forward" disabled={at === sans.length} onClick={() => walk.go(at + 1)} />
    </div>
  )
}

/** The moves of the line, with the current one marked. Tap one to jump there. */
export function LineMoves({ walk }: { walk: Walk }) {
  const { home } = walk
  if (walk.sans.length <= home) return null
  return (
    <p className="line-moves">
      {walk.sans.slice(home).map((san, i) => {
        const ply = home + i
        return (
          <button key={ply} aria-current={walk.at === ply + 1 ? 'step' : undefined} onClick={() => walk.go(ply + 1)}>
            {ply % 2 === 0 || i === 0 ? numbered([san], ply) : san}
          </button>
        )
      })}
    </p>
  )
}

/** The line after the right move, no deeper than you practice, but always the move itself. */
export const ownLine = (entry: Entry, ply: number, moves: number) =>
  (entry.line.length ? entry.line : [entry.uci]).slice(0, Math.max(1, moves * 2 - ply))

export interface Mistaken {
  color: Color
  key: string
  ply: number
  bad: string
  good: string
  /** Used if the full line can't be worked out. */
  punish: string[]
}

/** Loads the reasons a move is bad, and the line that shows it. */
export function useWhy(m: Mistaken | null): { why: Explanation | null; moves: string[] } {
  const s = useStore()
  const id = m ? `${m.color}|${m.key}|${m.bad}|${m.good}` : ''
  const [found, setFound] = useState<{ id: string; why: Explanation } | null>(null)
  useEffect(() => {
    if (!m) return
    let current = true
    void s
      .explain(m.color, m.key, m.ply, m.bad, m.good)
      .then((why) => current && setFound({ id, why }))
      .catch(() => current && setFound({ id, why: { facts: [], line: [] } }))
    return () => {
      current = false
    }
    // The id covers everything that matters in m.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const why = found?.id === id ? found.why : null
  return { why, moves: !why ? [] : why.line.length ? why.line : (m?.punish ?? []) }
}

/** The main reason a move is bad, with the line. */
export function Why({ why, walk }: { why: Explanation | null; walk: Walk }) {
  return (
    <>
      <p className="reason">{!why ? <span className="muted">Working out why…</span> : (why.facts[0] ?? 'Tap Show why to see what goes wrong.')}</p>
      <LineMoves walk={walk} />
    </>
  )
}

/** Further reasons, and what your opponents really did. */
export function MoreWhy({ why, walk, model }: { why: Explanation | null; walk: Walk; model: Model }) {
  const { home } = walk
  const after = walk.keys[home + 1]
  const best = walk.ucis[home + 1]
  const replies = after ? [...(model.nodes.get(after)?.moves.values() ?? [])] : []
  const faced = replies.reduce((n, r) => n + r.games, 0)
  const found = replies.find((r) => r.uci === best)?.games ?? 0
  return (
    <>
      {why?.facts.slice(1).map((f) => <p key={f}>{f}</p>)}
      {best && faced > 0 && (
        <p>{found} of {plural(faced, 'opponent')} found {numbered([walk.sans[home + 1]], home + 1)}.</p>
      )}
    </>
  )
}
