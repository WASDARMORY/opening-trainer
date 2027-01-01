import { useState } from 'react'
import type { Entry, TimeClass } from '../core/types'
import { useStore, type Backup } from '../services/store'
import { checkForUpdate } from '../services/updates'
import { InstallHint } from './InstallHint'
import { More, plural, Switch } from './parts'

const CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily']

function NumberField(p: { label: string; hint?: string; value: number; min: number; max: number; set: (n: number) => void }) {
  const [text, setText] = useState(String(p.value))
  return (
    <label className="field">
      {p.label}
      <input type="number" min={p.min} max={p.max} value={text} onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const n = Math.round(Math.min(p.max, Math.max(p.min, Number(text) || p.value)))
          setText(String(n))
          if (n !== p.value) p.set(n)
        }} />
      {p.hint && <small>{p.hint}</small>}
    </label>
  )
}

/** The question appears below the buttons, which may be at the bottom of the screen. */
const reveal = (e: HTMLElement | null) => e?.scrollIntoView({ block: 'nearest' })

const drillsIn = (entries: Entry[]) => entries.reduce((n, e) => n + e.history.filter((h) => h.from === 'drill').length, 0)
const contents = (games: number, drills: number) => `${plural(games, 'game')} and ${plural(drills, 'drill')}`

export function SettingsView() {
  const s = useStore()
  const c = s.settings
  const [token, setToken] = useState(c.lichessToken)
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState(false)
  const [version, setVersion] = useState('')
  const [sure, setSure] = useState(false)
  /** A backup waiting for your yes. */
  const [backup, setBackup] = useState<Backup | null>(null)

  const download = async () => {
    const url = URL.createObjectURL(new Blob([await s.backup()], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'opening-trainer-backup.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const choose = async (file?: File) => {
    if (!file) return
    setMessage('')
    setBackup(null)
    try {
      const found = s.openBackup(await file.text())
      // Nothing to lose yet, so no need to ask.
      if (s.games.size) setBackup(found)
      else await restore(found)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  const restore = async (from: Backup) => {
    setBackup(null)
    try {
      await s.restore(from)
      setMessage('Backup restored.')
      // Catch up on anything played since.
      if (s.lastSync) void s.sync()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  return (
    <div className="settings">
      <section className="panel">
        <h2>Which games count</h2>
        <div className="row">
          <NumberField label="Months of games" min={1} max={120} value={c.months} set={(months) => void s.saveSettings({ months })} />
          <NumberField label="Newest games to use" min={10} max={5000} value={c.maxGames} set={(maxGames) => void s.saveSettings({ maxGames })} />
        </div>
        {CLASSES.map((t) => (
          <Switch key={t} label={t[0].toUpperCase() + t.slice(1)} on={c.timeClasses.includes(t)}
            set={(on) => void s.saveSettings({ timeClasses: CLASSES.filter((x) => (x === t ? on : c.timeClasses.includes(x))) })} />
        ))}
        <Switch label="Rated games only" on={c.ratedOnly} set={(ratedOnly) => void s.saveSettings({ ratedOnly })} />
      </section>

      <section className="panel">
        <h2>What counts as a mistake</h2>
        <label className="field">
          A move that costs {c.threshold}% win chance or more
          <input type="range" min={3} max={15} value={c.threshold} onChange={(e) => void s.saveSettings({ threshold: Number(e.target.value) })} />
          <small>Lower finds smaller mistakes, higher only the big ones.</small>
        </label>
        <div className="row">
          <NumberField label="Opening length, in moves" min={4} max={20} value={c.openingMoves} set={(openingMoves) => void s.saveSettings({ openingMoves })} />
        </div>
        <More label="Advanced">
          <NumberField label="Stockfish depth" hint="Deeper is slower" min={12} max={24} value={c.deepDepth} set={(deepDepth) => void s.saveSettings({ deepDepth })} />
        </More>
        {s.pending > 0 && !s.working && (
          <p className="notice">
            <span>{s.pending} games to check with these settings</span>
            <button onClick={() => void s.analyze()}>Check now</button>
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Public games</h2>
        <p>
          Adds what players near your rating do. Needs a free token:{' '}
          <a href="https://lichess.org/account/oauth/token/create?description=Opening+Trainer" target="_blank" rel="noreferrer">create one on Lichess</a>, with no permissions ticked.
        </p>
        <form className="row" onSubmit={(e) => { e.preventDefault(); void s.saveSettings({ lichessToken: token.trim() }); setSaved(true) }}>
          <label className="field">
            Lichess token
            <input type="password" value={token} onChange={(e) => { setToken(e.target.value); setSaved(false) }} autoComplete="off" />
            <small>Only ever sent to Lichess.</small>
          </label>
          <button className="primary">Save token</button>
        </form>
        {saved && <p className="notice">{token.trim() ? 'Token saved.' : 'Token removed.'}</p>}
        {s.publicNotice && <p className="notice">{s.publicNotice}</p>}
      </section>

      <section className="panel">
        <h2>Your data</h2>
        <p>Stored only on this device. Use a backup to move it.</p>
        <div className="row">
          <button onClick={() => void download()}>Download backup</button>
          <label className={`button ${s.working ? 'off' : ''}`}>
            Restore backup
            <input type="file" accept="application/json" disabled={s.working}
              onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {sure ? (
            <>
              <button className="danger" onClick={() => void s.reset()}>Yes, delete everything</button>
              <button onClick={() => setSure(false)}>Cancel</button>
            </>
          ) : (
            <button onClick={() => setSure(true)}>Delete all data</button>
          )}
        </div>
        {backup && (
          <div className="notice asks" ref={reveal}>
            <span>
              This backup has {contents(backup.games.length, drillsIn(backup.entries))}. It replaces the {contents(s.games.size, drillsIn([...s.entries.values()]))} here now.
            </span>
            <button onClick={() => void restore(backup)}>Replace</button>
            <button onClick={() => setBackup(null)}>Keep mine</button>
          </div>
        )}
        {message && <p className="notice">{message}</p>}
        <InstallHint />
      </section>

      <section className="panel">
        <h2>App version</h2>
        <p className="muted">{__VERSION__}</p>
        <div className="row">
          <button onClick={() => {
            setVersion('Checking…')
            void checkForUpdate().then((found) =>
              setVersion(found === null ? "Couldn't check. Are you online?" : found ? 'Getting the new version…' : "You're up to date."))
          }}>Check for updates</button>
        </div>
        {version && <p className="notice" role="status">{version}</p>}
      </section>
    </div>
  )
}
