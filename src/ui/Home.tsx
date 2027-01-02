import { inScope, todaysItems } from '../core/model'
import { useStore } from '../services/store'
import type { Tab } from './App'
import type { Mode } from './Drill'
import { useNewGames } from './FixDrill'
import { Hero } from './Hero'
import { Icon, IconButton, type IconName } from './Icon'
import { ImportForm } from './ImportForm'
import { Unchecked } from './NothingYet'
import { plural } from './parts'

/** The first screen: what's waiting in each drill, and the way to everything else. */
export function Home({ go, drill }: { go: (tab: Tab) => void; drill: (mode: Mode) => void }) {
  const s = useStore()
  const fresh = useNewGames().positions.length
  const waiting = s.recap().left.length
  const toReview = s.reviewItems()
  const scoped = toReview.filter((i) => inScope(i, s.settings.drill))
  const due = todaysItems(scoped, s.settings.drill.newPerDay, Date.now()).length

  const drills: { mode: Mode; icon: IconName; name: string; note: string; ready: boolean }[] = [
    { mode: 'fix', icon: 'reset', name: 'Last games', note: fresh ? `${plural(fresh, 'new mistake')} to fix` : s.checkedGames.length || !s.pending ? 'Fix your latest mistakes' : 'Ready once your games are checked', ready: fresh > 0 },
    { mode: 'review', icon: 'Drill', name: 'Review', note: due ? `${due} due today` : scoped.length ? 'Done for today' : s.pending ? 'Ready once your games are checked' : toReview.length ? 'None in the openings you picked' : 'Nothing to review', ready: due > 0 },
    { mode: 'line', icon: 'play', name: 'Play the line', note: 'Practice against likely replies', ready: true },
  ]
  // One drill stands out: the first with something to do.
  const first = drills.find((d) => d.ready)
  const places: [Tab, string][] = [
    ['Recap', waiting ? String(waiting) : ''],
    ['Repertoire', ''],
    ['Progress', ''],
    ['Games', s.activeGames.length ? String(s.activeGames.length) : ''],
  ]

  return (
    <div className="home">
      <Hero>
        <div>
          <h2>Opening Trainer</h2>
          <p>Fix the mistakes in your own openings</p>
        </div>
        <IconButton icon="Settings" label="Settings" className="phone-only" onClick={() => go('Settings')} />
      </Hero>
      <Unchecked />
      {s.games.size ? (
        <div className="menu">
          {drills.map((d) => (
            <button key={d.mode} className={`tile-button ${d === first ? 'primary' : ''}`} onClick={() => drill(d.mode)}>
              <span className="chip"><Icon name={d.icon} /></span>
              <span><strong>{d.name}</strong><span className="small">{d.note}</span></span>
              <Icon name="forward" />
            </button>
          ))}
        </div>
      ) : (
        <ImportForm />
      )}
      {s.games.size > 0 && <div className="menu grid">
        {places.map(([tab, count]) => (
          <button key={tab} className="tile-button" onClick={() => go(tab)}>
            <span className="chip"><Icon name={tab} /></span>
            <span><strong>{tab}</strong></span>
            {count && <span className="muted small">{count}</span>}
          </button>
        ))}
      </div>}
    </div>
  )
}
