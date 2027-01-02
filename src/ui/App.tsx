import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Color, Game } from '../core/types'
import { store, useStore } from '../services/store'
import { updates } from '../services/updates'
import { closeAll, restoreScroll, step } from './back'
import { Drill, type Mode } from './Drill'
import { Games } from './Games'
import { Home } from './Home'
import { Icon, IconButton } from './Icon'
import { Lines } from './Lines'
import { PieceShapes } from './MiniBoard'
import { Mistakes } from './Mistakes'
import { Recap } from './Recap'
import { Progress } from './Progress'
import { Explore } from './Repertoire'
import { SettingsView } from './SettingsView'

const TABS = ['Home', 'Drill', 'Recap', 'Repertoire', 'Progress', 'Games'] as const
/** Settings opens from the main menu, which leaves room for the rest on a phone. */
export type Tab = (typeof TABS)[number] | 'Settings'
export interface Spot {
  color: Color
  sans: string[]
}

/** What is on screen. Kept in the browser's history, so swiping back works. */
interface View {
  tab: Tab
  mode: Mode
  /** A position to open on the board. Without one, the repertoire opens on your lines. */
  spot: Spot | null
  /** A mistake opened from the list of games. */
  seen: string
  /** An opening picked on the progress page. */
  only: { color: Color; family: string } | null
  /** The list of all mistakes, opened from the recap. */
  list?: boolean
}
const HOME: View = { tab: 'Home', mode: 'line', spot: null, seen: '', only: null }

const RESYNC_AFTER = 10 * 60_000

/** Picks up new games, or finishes a check that was cut short. */
function refresh() {
  if (store.working) return
  if (store.settings.username && store.lastSync && Date.now() - store.lastSync > RESYNC_AFTER) void store.sync()
  else if (store.pending && !store.paused) void store.analyze()
}

export function App() {
  const s = useStore()
  const [{ tab, mode, spot, seen, only, list }, setView] = useState(HOME)
  const [broken, setBroken] = useState(false)

  useEffect(() => {
    void store
      .load()
      .then(() => {
        // Ask the browser not to clear your games when it runs low on space.
        void navigator.storage?.persist?.().catch(() => {})
        refresh()
      })
      .catch(() => setBroken(true))
    // An installed app can stay open for days, so also look again when it comes back.
    const back = () => document.visibilityState === 'visible' && store.ready && refresh()
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [])

  useEffect(() => {
    history.scrollRestoration = 'manual'
    history.replaceState({ view: HOME }, '')
    const pop = (e: PopStateEvent) => {
      setView(e.state?.view ?? HOME)
      restoreScroll(e)
    }
    addEventListener('popstate', pop)
    return () => removeEventListener('popstate', pop)
  }, [])

  const updated = useSyncExternalStore(updates.subscribe, updates.ready)
  // Nothing is lost by switching on the main menu. Anywhere else, you choose when.
  const switchNow = updated && tab === 'Home' && !s.working
  useEffect(() => {
    if (switchNow) location.reload()
  }, [switchNow])

  if (broken)
    return <main className="page"><p className="notice">This browser is blocking storage, which the app needs to keep your games. Private windows often do this.</p></main>
  if (!s.ready) return <main className="page"><p className="muted">Loading…</p></main>
  const go = (next: Tab, more: Partial<View> = {}) => {
    const view: View = { ...HOME, ...more, tab: next }
    step({ view })
    setView(view)
    scrollTo({ top: 0 })
  }
  const open = (next: Spot) => go('Repertoire', { spot: next })
  const see = (game: Game) => {
    const item = s.items().find((i) => i.correction.mistakes.some((m) => m.games.some((g) => g.id === game.id)))
    // A move you have since made your own is no longer in the list of mistakes.
    if (!item) return open({ color: game.color, sans: game.sans.slice(0, game.analysis!.mistake!.ply) })
    go('Recap', { seen: item.entry.id })
  }

  return (
    <>
      <header className="top">
        <h1>Opening Trainer</h1>
        <nav aria-label="Main">
          {TABS.map((t) => (
            <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => (t === tab && mode !== 'review' && closeAll()) || go(t)}>
              <Icon name={t} /><span>{t}</span>
            </button>
          ))}
          {/* Phones reach this from the main menu, to keep the tab bar short. */}
          <button className="wide-only" aria-current={tab === 'Settings' ? 'page' : undefined} onClick={() => go('Settings')}>Settings</button>
        </nav>
      </header>
      {s.progress && (
        <div className="progress" role="status">
          <span>
            {s.progress.label}
            {s.progress.total > 0 && ` ${s.progress.done}/${s.progress.total}`}
          </span>
          {s.progress.total > 0 && <progress value={s.progress.done} max={s.progress.total} />}
          {s.progress.total > 0 && <IconButton icon="pause" label="Pause checking" onClick={() => s.stop()} />}
        </div>
      )}
      {s.error && (
        <div className="notice bad" role="alert">
          <span>{s.error}</span>
          <IconButton icon="close" label="Dismiss" onClick={() => s.dismissError()} />
        </div>
      )}
      {updated && !switchNow && (
        <div className="notice update" role="alert">
          <span>New version ready</span>
          <button className="primary" onClick={() => location.reload()}>Update</button>
        </div>
      )}
      <PieceShapes />
      <main className="page">
        {tab === 'Home' && <Home go={go} drill={(m) => (m === 'line' ? go('Drill') : go('Recap', { mode: m }))} />}
        {tab === 'Drill' && <Drill mode="line" importGames={() => go('Home')} playLine={() => go('Drill')} />}
        {tab === 'Recap' && (mode === 'review' ? <Drill mode="review" importGames={() => go('Home')} back={() => history.back()} playLine={() => go('Drill')} /> : !seen && !only && !list ? <Recap importGames={() => go('Home')} list={() => go('Recap', { list: true })} review={() => go('Recap', { mode: 'review' })} /> : <Mistakes importGames={() => go('Home')} key={seen + (only ? only.color + only.family : '')} start={seen} only={only} back={() => history.back()} open={open} />)}
        {tab === 'Repertoire' && (spot ? <Explore key={spot.color + spot.sans.join()} start={spot} back={() => go('Repertoire')} /> : <Lines />)}
        {tab === 'Progress' && <Progress importGames={() => go('Home')} see={(color, family) => go('Recap', { only: { color, family } })} />}
        {tab === 'Games' && <Games see={see} open={open} />}
        {tab === 'Settings' && <SettingsView />}
      </main>
    </>
  )
}
