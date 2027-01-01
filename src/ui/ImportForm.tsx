import { useState } from 'react'
import { useStore } from '../services/store'

/** Where your games come from: a Chess.com username, or a file. */
export function ImportForm({ onStart }: { onStart?: () => void }) {
  const s = useStore()
  const [name, setName] = useState(s.settings.username)
  const [result, setResult] = useState('')
  const ready = !!name.trim() && !s.working

  const connect = async () => {
    setResult('')
    onStart?.()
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
    <section className="panel">
      <h2>Import your games</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void connect() }}>
        <label className="field">
          Chess.com username
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" />
        </label>
        <button className="primary" disabled={!ready}>Import games</button>
        <label className={`button ${ready ? '' : 'off'}`}>
          Import a PGN file
          <input type="file" accept=".pgn,text/plain" disabled={!ready}
            onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      </form>
      <p className="muted small">Public games only. No password needed.</p>
      {result && <p className="notice">{result}</p>}
    </section>
  )
}
