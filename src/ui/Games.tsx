import { useState } from 'react'
import { numbered } from '../core/position'
import type { Game } from '../core/types'
import { useStore } from '../services/store'
import type { Spot } from './App'
import { keep, kept } from './back'
import { Icon, IconButton } from './Icon'
import { ImportForm } from './ImportForm'
import { Unchecked } from './NothingYet'
import { Choice, plural } from './parts'

/** Today, yesterday, or a date, with the year once it could be mistaken for a recent one. */
export const day = (time: number) => {
  const d = new Date(time)
  const now = new Date()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (d.toDateString() === now.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: now.getTime() - time < 300 * 86_400_000 ? undefined : 'numeric' })
}

/** A time for today, a day for anything older. */
const stamp = (time: number) =>
  day(time) === 'Today' ? new Date(time).toLocaleTimeString([], { timeStyle: 'short' }) : day(time)

interface Setup {
  show: 'all' | 'mistakes'
  find: string
  shown: number
}
const SETUP: Setup = { show: 'all', find: '', shown: 50 }

export function Games({ see, open }: { see: (game: Game) => void; open: (spot: Spot) => void }) {
  const s = useStore()
  const [editing, setEditing] = useState(false)
  const [setup, setSetup] = useState(() => kept<Setup>() ?? SETUP)
  const { show, find, shown } = setup
  const all = s.activeGames
  const wanted = find.trim().toLowerCase()
  const games = all.filter(
    (g) => (show === 'all' || g.analysis?.mistake) && `${g.opening}\n${g.opponent}`.toLowerCase().includes(wanted),
  )

  return (
    <>
      {s.lastSync > 0 && !editing ? (
        <section className="panel account">
          <div>
            <strong className="cut">{s.settings.username}</strong>
            <p className="muted small">Updated {stamp(s.lastSync)}</p>
          </div>
          <IconButton icon="options" label="Import options" onClick={() => setEditing(true)} />
          <button disabled={s.working} onClick={() => void s.sync()}>Get new games</button>
        </section>
      ) : (
        <ImportForm onStart={() => setEditing(false)} />
      )}

      <Unchecked />

      {all.length > 0 && (
        <>
          <div className="bar-row">
            <Choice label="Show" value={show} set={(v) => setSetup({ ...SETUP, find, show: v })}
              options={[['all', 'All'], ['mistakes', 'With a mistake']]} />
            <input type="search" aria-label="Find a game" placeholder="Opening or player" value={find} enterKeyHint="search"
              autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              onChange={(e) => setSetup({ ...SETUP, show, find: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
          </div>
          <h2>{games.length === all.length ? plural(all.length, 'game') : `${games.length} of ${plural(all.length, 'game')}`}</h2>
          {!games.length && <p className="muted">No games match.</p>}
          {games.length > 0 && <ul className="plain panel games">
            {games.slice(0, shown).map((g) => {
              const m = g.analysis?.mistake
              const left = s.left(g)
              return (
                <li key={g.id}>
                  <span className={`result ${g.result}`} title={{ win: 'Won', loss: 'Lost', draw: 'Drew' }[g.result]}>
                    {{ win: 'W', loss: 'L', draw: 'D' }[g.result]}
                  </span>
                  <span className="about">
                    <FullName name={g.opening} />
                    <span className="muted small opening">
                      {g.endTime > 0 && `${day(g.endTime)} · `}
                      {g.color === 'w' ? 'White' : 'Black'} vs {g.url ? <a href={g.url} target="_blank" rel="noreferrer">{g.opponent}</a> : g.opponent}
                    </span>
                    {left && (
                      <button className={`link small left ${left.loss ? 'bad' : ''}`}
                        onClick={() => { keep(setup); open({ color: g.color, sans: g.sans.slice(0, left.by === 'you' ? left.ply : left.ply + 1) }) }}>
                        {left.by === 'you' ? 'You' : 'They'} left your line: {numbered([left.san], left.ply)}, not {left.line.join(' or ')}
                        {left.loss !== undefined && (left.loss ? ` (−${Math.round(left.loss)}%)` : ' (no harm)')}
                      </button>
                    )}
                  </span>
                  {!g.analysis ? !s.working && <span className="muted small">Not checked</span> : m ? (
                    <button className="slip" aria-label={`First mistake: ${numbered([m.san], m.ply)}`}
                      onClick={() => { keep(setup); see(g) }}>
                      {numbered([m.san], m.ply)}<Icon name="forward" />
                    </button>
                  ) : <span className="tag known">Clean</span>}
                </li>
              )
            })}
          </ul>}
          {games.length > shown && <button onClick={() => setSetup({ ...setup, shown: shown + 100 })}>Show more</button>}
        </>
      )}
    </>
  )
}

function FullName({ name }: { name: string }) {
  const [family, ...rest] = name.split(': ')
  return <span className="opening">{family}{rest.length > 0 && <span className="variation"><i>: </i>{rest.join(': ')}</span>}</span>
}
