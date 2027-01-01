import { useState } from 'react'
import { useStore } from '../services/store'
import { InstallHint } from './InstallHint'
import { More, plural } from './parts'

/** Where your games come from: a Chess.com username, or a file. */
export function ImportForm({ onStart }: { onStart?: () => void }) {
  const s = useStore()
  const [name, setName] = useState(s.settings.username)
  const [result, setResult] = useState('')

  /** Someone else's games are already here. */
  const other = s.games.size > 0 && !!name.trim() && !!s.settings.username && name.trim().toLowerCase() !== s.settings.username.toLowerCase()
  const ready = !!name.trim() && (!s.working || other)

  const connect = async (add = false) => {
    setResult('')
    onStart?.()
    await s.sync(name, add)
  }
  const upload = async (file?: File) => {
    if (!file) return
    setResult('')
    const r = await s.importPgn(await file.text(), name)
    setResult(
      r.found
        ? `Added ${plural(r.added, 'new game')} (${r.found} usable in the file).`
        : `No finished standard games by “${name.trim()}” in that file. The username has to match the one in the PGN.`,
    )
  }

  return (
    <>
      {!s.games.size && <InstallHint first />}
      <section className="panel">
        <h2>Import your games</h2>
        <form className="row import" onSubmit={(e) => { e.preventDefault(); void connect() }}>
          <label className="field">
            Chess.com username
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" />
          </label>
          <button className="primary" disabled={!ready}>{other ? 'Replace my games' : s.working && !s.games.size ? 'Importing…' : 'Import games'}</button>
          {other && <button type="button" disabled={!ready} onClick={() => void connect(true)}>Add to my games</button>}
        </form>
        <p className="muted small">
          {other ? `You have ${plural(s.games.size, 'game')} from ${s.settings.username}.` : 'Public games only. No password needed.'}
        </p>
        <More label="Use a PGN file instead">
          <label className={`button ${ready ? '' : 'off'}`}>
            Choose a file
            <input type="file" accept=".pgn,text/plain" disabled={!ready}
              onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = '' }} />
          </label>
        </More>
        {result && <p className="notice">{result}</p>}
      </section>
    </>
  )
}
