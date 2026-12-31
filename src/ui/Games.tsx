import { useState } from 'react'
import { numbered } from '../core/position'
import { useStore } from '../services/store'
import type { Spot } from './App'
import { IconButton } from './Icon'

export function Games({ open }: { open: (spot: Spot) => void }) {
  const s = useStore()
  const [name, setName] = useState(s.settings.username)
  const [result, setResult] = useState('')
  const [editing, setEditing] = useState(false)
  const [shown, setShown] = useState(50)
  const games = s.activeGames
  const ready = !!name.trim() && !s.working

  const connect = async () => {
    setResult('')
    setEditing(false)
    await s.saveSettings({ username: name.trim() })
    await s.sync()
  }
  const upload = async (file?: File) => {
    if (!file) return
    setResult('')
    await s.saveSettings({ username: name.trim() })
    const r = await s.importPgn(await file.text())
    setResult(
      r.found
        ? `Added ${r.added} new game${r.added === 1 ? '' : 's'} (${r.found} usable in the file).`
        : `No finished standard games by “${name.trim()}” in that file. The username has to match the one in the PGN.`,
    )
  }

  return (
    <>
      {s.lastSync > 0 && !editing ? (
        <section className="panel account">
          <div>
            <strong>{s.settings.username}</strong>
            <p className="muted small">Checked {new Date(s.lastSync).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
          </div>
          <IconButton icon="options" label="Import options" onClick={() => setEditing(true)} />
          <IconButton icon="reset" label="Check for new games" disabled={s.working} onClick={() => void s.sync()} />
        </section>
      ) : (
        <section className="panel">
          <h2>Import your games</h2>
          <form className="row" onSubmit={(e) => { e.preventDefault(); void connect() }}>
            <label className="field">
              Chess.com username
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            </label>
            <button className="primary" disabled={!ready}>Import games</button>
            <label className={`button ${ready ? '' : 'off'}`}>
              Import a PGN file
              <input type="file" accept=".pgn,text/plain" disabled={!ready}
                onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = '' }} />
            </label>
          </form>
          <p className="muted small">Public games only. No password needed.</p>
        </section>
      )}
      {result && <p className="notice">{result}</p>}

      {s.pending > 0 && !s.working && (
        <p className="notice">
          <span>{s.pending} games not checked yet</span>
          <button onClick={() => void s.analyze()}>Check now</button>
        </p>
      )}

      {games.length > 0 && (
        <>
          <h2>{games.length} games</h2>
          <ul className="plain panel games">
            {games.slice(0, shown).map((g) => {
              const m = g.analysis?.mistake
              return (
                <li key={g.id}>
                  <span className={`result ${g.result}`} title={{ win: 'Won', loss: 'Lost', draw: 'Drew' }[g.result]}>
                    {{ win: 'W', loss: 'L', draw: 'D' }[g.result]}
                  </span>
                  <span className="about">
                    <span className="opening">{g.opening}</span>
                    <span className="muted small">
                      {g.color === 'w' ? 'White' : 'Black'} vs {g.url ? <a href={g.url} target="_blank" rel="noreferrer">{g.opponent}</a> : g.opponent}
                      {g.endTime > 0 && ` · ${new Date(g.endTime).toLocaleDateString([], { month: 'short', day: 'numeric' })}`}
                    </span>
                  </span>
                  {!g.analysis ? <span className="muted small">Not checked</span> : m ? (
                    <button className="quiet slip" aria-label={`First mistake: ${numbered([m.san], m.ply)}`}
                      onClick={() => open({ color: g.color, sans: g.sans.slice(0, m.ply) })}>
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
