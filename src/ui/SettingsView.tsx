import { useState } from 'react'
import type { Entry, TimeClass } from '../core/types'
import { useStore, type Backup } from '../services/store'
import { checkForUpdate } from '../services/updates'
import { InstallHint } from './InstallHint'
import { Unchecked } from './NothingYet'
import { More, plural, Switch } from './parts'

const CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily']

/** A number picked from a few sensible ones. One set earlier to something else stays on offer. */
function Pick(p: { label: string; value: number; options: number[]; name?: (n: number) => string; set: (n: number) => void }) {
  const all = [...new Set([...p.options, p.value])].sort((a, b) => a - b)
  return (
    <label className="pick">
      {p.label}
      <select aria-label={p.label} value={p.value} onChange={(e) => p.set(Number(e.target.value))}>
        {all.map((n) => <option key={n} value={n}>{p.name ? p.name(n) : n}</option>)}
      </select>
    </label>
  )
}

const DEPTHS: Record<number, string> = { 14: 'Quick', 18: 'Normal', 22: 'Thorough, slower' }
/** When this version was built, in your own time zone. */
const built = new Date(`${__VERSION__.slice(0, 16).replace(' ', 'T')}Z`)

/** The question appears below the buttons, which may be at the bottom of the screen. */
const reveal = (e: HTMLElement | null) => e?.scrollIntoView({ block: 'nearest' })

const drillsIn = (entries: Entry[]) => entries.reduce((n, e) => n + e.history.filter((h) => h.from === 'drill').length, 0)
const contents = (games: number, drills: number, lines: number) =>
  lines ? `${plural(games, 'game')}, ${plural(drills, 'drill')} and ${plural(lines, 'line')}` : `${plural(games, 'game')} and ${plural(drills, 'drill')}`

export function SettingsView() {
  const s = useStore()
  const c = s.settings
  const [token, setToken] = useState(c.lichessToken)
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState(false)
  const [version, setVersion] = useState('')
  /** A backup waiting for your yes. */
  const [backup, setBackup] = useState<Backup | null>(null)

  /** Going further back takes more games from Chess.com, so fetch them now. */
  const lookBack = async (months: number) => {
    const further = months > c.months
    await s.saveSettings({ months })
    if (further && s.lastSync && !s.working) void s.sync()
  }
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
      if (s.games.size || s.lines.length) setBackup(found)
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
        <div className="kinds">
          {CLASSES.map((t) => (
            <Switch key={t} label={t[0].toUpperCase() + t.slice(1)} on={c.timeClasses.includes(t)}
              set={(on) => void s.saveSettings({ timeClasses: CLASSES.filter((x) => (x === t ? on : c.timeClasses.includes(x))) })} />
          ))}
        </div>
        <Switch label="Rated games only" on={c.ratedOnly} set={(ratedOnly) => void s.saveSettings({ ratedOnly })} />
        <Pick label="Import" value={c.months} options={[1, 3, 6, 12, 24]}
          name={(n) => (n === 1 ? 'Latest month' : `Last ${n} months`)} set={(months) => void lookBack(months)} />
        <Pick label="Use at most" value={c.maxGames} options={[100, 300, 500, 1000, 2000]}
          name={(n) => `${n} newest`} set={(maxGames) => void s.saveSettings({ maxGames })} />
      </section>

      <section className="panel">
        <h2>What counts as a mistake</h2>
        <label className="field">
          A move that costs {c.threshold}% win chance or more
          <input type="range" min={3} max={15} value={c.threshold} onChange={(e) => void s.saveSettings({ threshold: Number(e.target.value) })} />
          <span className="ends"><small>More mistakes</small><small>Only big ones</small></span>
        </label>
        <Pick label="Look at the first" value={c.openingMoves} options={[4, 6, 8, 10, 12, 15]}
          name={(n) => `${n} moves`} set={(openingMoves) => void s.saveSettings({ openingMoves })} />
        <Pick label="Stockfish check" value={c.deepDepth} options={[14, 18, 22]}
          name={(n) => DEPTHS[n] ?? `Depth ${n}`} set={(deepDepth) => void s.saveSettings({ deepDepth })} />
      </section>

      <section className="panel">
        <h2>Backup</h2>
        <p>Your games and drills are stored only on this device. A backup can move them or bring them back.</p>
        <div className="row two">
          <button onClick={() => void download()}>Download backup</button>
          <label className={`button ${s.working ? 'off' : ''}`}>
            Restore backup
            <input type="file" accept="application/json" disabled={s.working}
              onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} />
          </label>
        </div>
        {backup && (
          <div className="notice asks" ref={reveal}>
            <span>
              This backup has {contents(backup.games.length, drillsIn(backup.entries), backup.lines?.length ?? 0)}. It replaces the {contents(s.games.size, drillsIn([...s.entries.values()]), s.lines.length)} here now.
            </span>
            <button onClick={() => void restore(backup)}>Replace</button>
            <button onClick={() => setBackup(null)}>Keep mine</button>
          </div>
        )}
        {message && <p className="notice">{message}</p>}
        <InstallHint />
      </section>

      <section className="panel">
        <h2>Public games</h2>
        <p>{c.lichessToken ? 'On.' : 'Optional.'} Drills can include the moves Lichess players near your rating make. When you build a line, you also see how often they and masters play each move, and win with it.</p>
        <More label={c.lichessToken ? 'Change token' : 'Set up'}>
          <p>
            <a href="https://lichess.org/account/oauth/token/create?description=Opening+Trainer" target="_blank" rel="noreferrer">Create a free token on Lichess</a>, leave every permission unticked, and paste it here.
          </p>
          <form className="row" onSubmit={(e) => { e.preventDefault(); void s.saveSettings({ lichessToken: token.trim() }); setSaved(true) }}>
            <label className="field">
              Lichess token
              <input type="password" value={token} onChange={(e) => { setToken(e.target.value); setSaved(false) }} autoComplete="off" />
              <small>Only ever sent to Lichess.</small>
            </label>
            <button className="primary">Save token</button>
          </form>
        </More>
        {saved && <p className="notice">{token.trim() ? 'Token saved.' : 'Token removed.'}</p>}
        {s.publicNotice && <p className="notice">{s.publicNotice}</p>}
      </section>

      <section className="panel">
        <h2>App</h2>
        <p className="muted small">Updated {Number.isNaN(+built) ? __VERSION__ : built.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
        <div className="row">
          <button onClick={() => {
            setVersion('Checking…')
            void checkForUpdate().then((found) =>
              setVersion(found === null ? "Couldn't check. Are you online?" : found ? 'Getting the new version…' : "You're up to date."))
          }}>Check for updates</button>
        </div>
        {version && <p className="notice" role="status">{version}</p>}
        {s.games.size > 0 && (
          <More label="Delete all data">
            <p>Removes your games, drills and settings from this device. Only a backup can bring them back.</p>
            <button className="danger" onClick={() => void s.reset()}>Delete everything</button>
          </More>
        )}
      </section>
      <Unchecked floating />
    </div>
  )
}
