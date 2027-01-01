import { useState } from 'react'
import { byOpening, periods, studied, summarize, trend, workOn, type Period, type Trend } from '../core/progress'
import type { Status } from '../core/srs'
import type { Color } from '../core/types'
import { useStore } from '../services/store'
import { Icon } from './Icon'
import { NothingYet } from './NothingYet'
import { Choice, pct, plural, StatusTag } from './parts'

const RECENT = 30
const WEEK = 7 * 86_400_000
const STATUSES: Status[] = ['known', 'learning', 'new', 'missed', 'forgotten']
const CHANGE: Record<Trend, string> = {
  better: 'Fewer opening mistakes lately',
  worse: 'More opening mistakes lately',
  same: 'About as many mistakes as before',
}
const side = (c: Color) => (c === 'w' ? 'White' : 'Black')

export function Progress({ see, importGames }: { see: (color: Color, family: string) => void; importGames: () => void }) {
  const s = useStore()
  const [color, setColor] = useState<Color | 'both'>('both')
  const [all, setAll] = useState(false)
  const moves = s.settings.openingMoves

  if (!s.checkedGames.length)
    return <NothingYet importGames={importGames} />

  const fits = (c: Color) => color === 'both' || c === color
  const games = s.checkedGames.filter((g) => fits(g.color))
  const recent = summarize(games.slice(0, RECENT), moves)
  const before = summarize(games.slice(RECENT, RECENT * 2), moves)
  const change = trend(recent, before)

  const entries = [...s.entries.values()].filter((e) => fits(e.color))
  const real = studied(entries)
  const tests = real.right + real.wrong
  const since = Date.now() - WEEK
  const drills = entries.flatMap((e) => e.history).filter((h) => h.from === 'drill' && h.at > since)
  const items = s.items().filter((i) => fits(i.entry.color))
  const { by, list } = periods(games, moves)
  const openings = byOpening(games, moves)
  const next = workOn(items, openings)
  const count = (status: Status) => items.filter((i) => i.status === status).length
  const known = count('known')
  const learning = count('learning')

  return (
    <>
      <div className="bar-row">
        <Choice label="Color" value={color} set={setColor} options={[['both', 'Both'], ['w', 'White'], ['b', 'Black']]} />
      </div>
      {!games.length ? (
        <p className="muted">No checked games with this color.</p>
      ) : (
        <>
          <div className="pair">
            <section className="panel">
              <h2 className={change === 'better' ? 'good' : undefined}>{change ? CHANGE[change] : `Your last ${plural(recent.games, 'game')}`}</h2>
              <div className="figures">
                <Figure value={pct(recent.mistakeRate)} label="of games had a mistake" was={change && pct(before.mistakeRate)} />
                <Figure value={`${recent.cleanMoves.toFixed(1)} of ${moves}`} label="good moves to start" was={change && before.cleanMoves.toFixed(1)} />
              </div>
              {change && <p className="muted small">Your last {recent.games} games against the {before.games} before</p>}
            </section>
            {next && (
              <button className="tile-button" onClick={() => see(next.color, next.family)}>
                <span>
                  <span className="muted small">Work on this next</span>
                  <strong>{next.family}</strong>
                  <span className="muted small">as {side(next.color)}, mistakes in {Math.round(next.mistakeRate * next.games)} of {plural(next.games, 'game')}</span>
                </span>
                <Icon name="forward" />
              </button>
            )}
          </div>

          <section className="panel">
            <h2>{items.length ? `${known} of ${plural(items.length, 'mistake')} learned` : 'No mistakes to learn from yet'}</h2>
            {items.length > 0 && (
              <>
                <div className="learned" role="img" aria-label={`${known} known, ${learning} being learned, ${items.length - known - learning} to go`}>
                  <i style={{ width: `${(known / items.length) * 100}%` }} />
                  <i className="part" style={{ width: `${(learning / items.length) * 100}%` }} />
                </div>
                <p className="counts">
                  {STATUSES.map((status) => [status, count(status)] as const)
                    .filter(([, n]) => n > 0)
                    .map(([status, n]) => <span key={status}><strong>{n}</strong> <StatusTag status={status} /></span>)}
                </p>
              </>
            )}
            {drills.length > 0 && <p className="small">{plural(drills.length, 'drill')} this week, {pct(drills.filter((h) => h.ok).length / drills.length)} right first time.</p>}
            {tests > 0 && <p className="small">In real games after drilling, you got {real.right} of {tests} right.</p>}
          </section>

          <section className="panel">
            <h2>Mistakes by {by}</h2>
            <p className="muted small">Share of games with an opening mistake</p>
            <Columns list={list} by={by} />
            <details>
              <summary>Show as a table</summary>
              <table>
                <thead>
                  <tr>
                    <th>{by === 'week' ? 'Week of' : 'Month'}</th><th className="num">Games</th>
                    <th className="num">With a mistake</th><th className="num">Good moves</th>
                  </tr>
                </thead>
                <tbody>
                  {[...list].reverse().map((p) => (
                    <tr key={p.start}>
                      <td>{p.label}</td><td className="num">{p.games}</td>
                      <td className="num">{pct(p.mistakeRate)}</td><td className="num">{p.cleanMoves.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </section>

          <section className="panel">
            <h2>By opening</h2>
            <table>
              <thead>
                <tr>
                  <th>Opening</th><th className="num">Games</th>
                  <th className="num">Score</th><th className="num">Mistakes</th>
                </tr>
              </thead>
              <tbody>
                {(all ? openings : openings.slice(0, 8)).map((o) => {
                  const as = <small className="side-note">as {side(o.color)}</small>
                  return (
                  <tr key={o.color + o.family}>
                    <td>{o.mistakeRate > 0 ? <button className="to-mistakes" onClick={() => see(o.color, o.family)}><span>{o.family}</span> {as}</button> : <>{o.family} {as}</>}</td>
                    <td className="num">{o.games}</td>
                    <td className="num">{pct(o.score)}</td>
                    <td className="num">{pct(o.mistakeRate)}</td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
            {openings.length > 8 && !all && <button onClick={() => setAll(true)}>Show all {openings.length}</button>}
          </section>
          {s.pending > 0 && <p className="muted small">{plural(s.pending, 'game')} still to be checked.</p>}
        </>
      )}
    </>
  )
}

const Figure = (p: { value: string; label: string; was: string | null }) => (
  <p>
    <b>{p.value}</b>
    <span>{p.label}</span>
    {p.was && <small>was {p.was}</small>}
  </p>
)

/** Share of games with a mistake in each period. The table below it has the same numbers. */
function Columns({ list, by }: { list: Period[]; by: 'week' | 'month' }) {
  const top = Math.max(...list.map((p) => p.mistakeRate)) > 0.5 ? 1 : 0.5
  const at = (x: number) => `${(x / top) * 100}%`
  const ticks = [0, 0.5, 1].map((x) => x * top)
  return (
    <div className="chart">
      <div className="axis" aria-hidden="true">
        {ticks.map((t) => <span key={t} style={{ bottom: at(t) }}>{pct(t)}</span>)}
      </div>
      <div className="plot">
        {ticks.map((t) => <hr key={t} style={{ bottom: at(t) }} />)}
        {list.map((p, i) => {
          const name = by === 'week' ? `Week of ${p.label}` : p.label
          return (
            <div key={p.start} className="col" tabIndex={0} role="img"
              aria-label={`${name}: ${pct(p.mistakeRate)} of ${plural(p.games, 'game')}`}>
              <div className="stem">
                <i style={{ height: at(p.mistakeRate) }} />
                {i === list.length - 1 && <b style={{ bottom: at(p.mistakeRate) }}>{pct(p.mistakeRate)}</b>}
              </div>
              <span className="tip">{name}: <strong>{pct(p.mistakeRate)}</strong> of {plural(p.games, 'game')}</span>
            </div>
          )
        })}
      </div>
      <div className="days" aria-hidden="true">{list.map((p) => <span key={p.start}>{p.tick}</span>)}</div>
    </div>
  )
}
