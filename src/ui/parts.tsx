import { useSyncExternalStore, type ReactNode } from 'react'
import type { Odds } from '../core/model'
import type { Status } from '../core/srs'
import type { MoveSource } from '../core/types'
import { Scene } from './Hero'

const narrow = matchMedia('(max-width: 820px)')
const watch = (f: () => void) => {
  narrow.addEventListener('change', f)
  return () => narrow.removeEventListener('change', f)
}
/** Same width as the phone rules in styles.css. */
export const usePhone = () => useSyncExternalStore(watch, () => narrow.matches)

export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`
/** How far off a later day is. */
export const when = (time: number) => {
  const days = Math.round((new Date(time).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
  return days < 1 ? 'later today' : days === 1 ? 'tomorrow' : `in ${days} days`
}
export const points = (n: number) => plural(Math.max(1, Math.round(n)), 'point')

export const pct = (x: number) => {
  const v = x * 100
  return v > 0 && v < 1 ? '<1%' : `${Math.round(v)}%`
}

export function Switch(p: { label: string; hint?: string; on: boolean; disabled?: boolean; set: (on: boolean) => void }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={p.on} disabled={p.disabled} onChange={(e) => p.set(e.target.checked)} />
      <span>
        {p.label}
        {p.hint && <small>{p.hint}</small>}
      </span>
    </label>
  )
}

export function Choice<T extends string>(p: { label: string; value: T; options: [T, string][]; set: (v: T) => void }) {
  return (
    <div className="choice" role="group" aria-label={p.label}>
      {p.options.map(([v, text]) => (
        <button key={v} aria-pressed={v === p.value} onClick={() => p.set(v)}>{text}</button>
      ))}
    </div>
  )
}

const STATUS: Record<Status, string> = {
  new: 'Not drilled yet', learning: 'Learning', known: 'Known', missed: 'Missed', forgotten: 'Forgotten',
}
export const StatusTag = ({ status }: { status: Status }) => <span className={`tag ${status}`}>{STATUS[status]}</span>

export const SOURCE: Record<MoveSource, string> = {
  played: 'You already play this.',
  popular: 'Masters play this most.',
  engine: "Stockfish's first choice.",
  manual: 'Your own choice.',
}

export function OddsTable({ odds, played, onPick }: { odds: Odds[]; played?: string; onPick?: (uci: string) => void }) {
  const hasPublic = odds.some((o) => o.publicShare !== null)
  const hasOwn = odds.some((o) => o.ownShare !== null)
  return (
    <table className="odds">
      <thead>
        <tr>
          <th>Reply</th><th>Chance</th>
          {hasOwn && <th className="num">Your games</th>}
          {hasPublic && <th className="num">Public</th>}
        </tr>
      </thead>
      <tbody>
        {odds.slice(0, 8).map((o) => (
          <tr key={o.uci} className={o.uci === played ? 'on' : ''}>
            <td>{onPick ? <button className="link" onClick={() => onPick(o.uci)}>{o.san}</button> : o.san}</td>
            <td>
              <span className="bar"><i style={{ width: `${o.chance * 100}%` }} /></span> {pct(o.chance)}
            </td>
            {hasOwn && <td className="num">{o.ownGames}</td>}
            {hasPublic && <td className="num">{pct(o.publicShare ?? 0)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** The opening as a heading, with the variation in small print below it. */
export function OpeningName({ name }: { name: string }) {
  const [family, ...rest] = name.split(': ')
  return (
    <div>
      <h2>{family}</h2>
      {rest.length > 0 && <p className="muted small opening" title={name}>{rest.join(': ')}</p>}
    </div>
  )
}

/** Details that would otherwise crowd the screen. */
export const More = ({ label = 'Details', children }: { label?: string; children: ReactNode }) => (
  <details className="more"><summary>{label}</summary><div>{children}</div></details>
)

export const Empty = ({ title, done, children }: { title: string; done?: boolean; children: ReactNode }) => (
  <section className="empty panel"><Scene done={done} /><h2>{title}</h2>{children}</section>
)

/** Puts the keyboard on what comes next, so Enter is enough to carry on. */
export const focus = (e: HTMLElement | null) => e?.focus({ preventScroll: true })
