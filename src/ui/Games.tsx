import { useState } from 'react'
import { numbered } from '../core/position'
import type { Game } from '../core/types'
import { useStore } from '../services/store'
import { IconButton } from './Icon'
import { ImportForm } from './ImportForm'
import { plural } from './parts'

/** A time for today, a date for anything older. */
const stamp = (time: number) => {
  const d = new Date(time)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { timeStyle: 'short' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export function Games({ see }: { see: (game: Game) => void }) {
  const s = useStore()
  const [editing, setEditing] = useState(false)
  const [shown, setShown] = useState(50)
  const games = s.activeGames

  return (
    <>
      {s.lastSync > 0 && !editing ? (
        <section className="panel account">
          <div>
            <strong>{s.settings.username}</strong>
            <p className="muted small">Updated {stamp(s.lastSync)}</p>
          </div>
          <IconButton icon="options" label="Import options" onClick={() => setEditing(true)} />
          <IconButton icon="reset" label="Check for new games" disabled={s.working} onClick={() => void s.sync()} />
        </section>
      ) : (
        <ImportForm onStart={() => setEditing(false)} />
      )}

      {s.pending > 0 && !s.working && (
        <p className="notice">
          <span>{plural(s.pending, 'game')} not checked yet</span>
          <button onClick={() => void s.analyze()}>Check now</button>
        </p>
      )}

      {games.length > 0 && (
        <>
          <h2>{plural(games.length, 'game')}</h2>
          <ul className="plain panel games">
            {games.slice(0, shown).map((g) => {
              const m = g.analysis?.mistake
              return (
                <li key={g.id}>
                  <span className={`result ${g.result}`} title={{ win: 'Won', loss: 'Lost', draw: 'Drew' }[g.result]}>
                    {{ win: 'W', loss: 'L', draw: 'D' }[g.result]}
                  </span>
                  <span className="about">
                    <FullName name={g.opening} />
                    <span className="muted small opening">
                      {g.endTime > 0 && `${new Date(g.endTime).toLocaleDateString([], { month: 'short', day: 'numeric' })} · `}
                      {g.color === 'w' ? 'White' : 'Black'} vs {g.url ? <a href={g.url} target="_blank" rel="noreferrer">{g.opponent}</a> : g.opponent}
                    </span>
                  </span>
                  {!g.analysis ? !s.working && <span className="muted small">Not checked</span> : m ? (
                    <button className="quiet slip" aria-label={`First mistake: ${numbered([m.san], m.ply)}`}
                      onClick={() => see(g)}>
                      {numbered([m.san], m.ply)}
                    </button>
                  ) : <span className="tag known">Clean</span>}
                </li>
              )
            })}
          </ul>
          {games.length > shown && <button onClick={() => setShown(shown + 100)}>Show more</button>}
        </>
      )}
    </>
  )
}

function FullName({ name }: { name: string }) {
  const [family, ...rest] = name.split(': ')
  return <span className="opening">{family}{rest.length > 0 && <span className="variation"><i>: </i>{rest.join(': ')}</span>}</span>
}
