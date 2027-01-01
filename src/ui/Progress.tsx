import { useState } from 'react'
import { byOpening, periods, studied, summarize, type Period } from '../core/progress'
import type { Status } from '../core/srs'
import type { Color } from '../core/types'
import { useStore } from '../services/store'
import { Choice, Empty, pct, plural, StatusTag } from './parts'

const RECENT = 20
const WEEK = 7 * 86_400_000
const STATUSES: Status[] = ['known', 'learning', 'new', 'missed', 'forgotten']

export function Progress({ see }: { see: (color: Color, family: string) => void }) {
  const s = useStore()
  const [color, setColor] = useState<Color | 'both'>('both')
  const [all, setAll] = useState(false)
  const moves = s.settings.openingMoves

  if (!s.checkedGames.length)
    return (
      <Empty title="No progress to show yet">
        <p>{s.games.size ? 'Your games are still being checked.' : 'Import your games to start tracking.'}</p>
      </Empty>
    )

  const fits = (c: Color) => color === 'both' || c === color
  const games = s.checkedGames.filter((g) => fits(g.color))
  const recent = summarize(games.slice(0, RECENT), moves)
  const before = summarize(games.slice(RECENT, RECENT * 2), moves)
  const compare = before.games >= RECENT / 2

  const entries = [...s.entries.values()].filter((e) => fits(e.color))
  const real = studied(entries)
  const tests = real.right + real.wrong
  const since = Date.now() - WEEK
  const drills = entries.flatMap((e) => e.history).filter((h) => h.from === 'drill' && h.at > since)
  const items = s.items().filter((i) => fits(i.entry.color))
  const { by, list } = periods(games, moves)
  const openings = byOpening(games, moves)

  return (
    <>
      <div className="row">
        <Choice label="Color" value={color} set={setColor} options={[['both', 'Both'], ['w', 'White'], ['b', 'Black']]} />
      </div>
      {!games.length ? (
        <p className="muted">No checked games with this color.</p>
      ) : (
        <>
          <div className="tiles">
            <Tile label="Games with a mistake" value={pct(recent.mistakeRate)}
              note={compare ? `Last ${recent.games}, was ${pct(before.mistakeRate)}` : `Last ${plural(recent.games, 'game')}`} />
            <Tile label="Good opening moves" value={`${recent.cleanMoves.toFixed(1)} of ${moves}`}
              note={compare ? `Last ${recent.games}, was ${before.cleanMoves.toFixed(1)}` : 'Before the first mistake'} />
            <Tile label="Drills that paid off" value={tests ? `${real.right} of ${tests}` : 'None yet'}
              note="Right in real games" />
            <Tile label="Drills this week" value={String(drills.length)}
              note={drills.length ? `${pct(drills.filter((h) => h.ok).length / drills.length)} right first time` : 'Last 7 days'} />
          </div>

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
            <h2>Your mistakes</h2>
            <p className="counts">
              {STATUSES.map((status) => [status, items.filter((i) => i.status === status).length] as const)
                .filter(([, n]) => n > 0)
                .map(([status, n]) => <span key={status}><strong>{n}</strong> <StatusTag status={status} /></span>)}
              {!items.length && 'No mistakes to learn from yet.'}
            </p>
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
                  const side = <small className="side-note">as {o.color === 'w' ? 'White' : 'Black'}</small>
                  return (
                  <tr key={o.color + o.family}>
                    <td>{o.mistakeRate > 0 ? <button className="to-mistakes" onClick={() => see(o.color, o.family)}><span>{o.family}</span> {side}</button> : <>{o.family} {side}</>}</td>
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

const Tile = (p: { label: string; value: string; note: string }) => (
  <section className="panel tile">
    <span className="small">{p.label}</span>
    <b>{p.value}</b>
    <small>{p.note}</small>
  </section>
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
