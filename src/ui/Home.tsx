import { inScope, todaysItems } from '../core/model'
import { useStore } from '../services/store'
import type { Tab } from './App'
import type { Mode } from './Drill'
import { Hero } from './Hero'
import { Icon, IconButton, type IconName } from './Icon'
import { ImportForm } from './ImportForm'
import { Unchecked } from './NothingYet'
import { plural } from './parts'

/** The first screen: what's waiting in the recap and each drill, and the way to everything else. */
export function Home({ go, drill }: { go: (tab: Tab) => void; drill: (mode: Mode) => void }) {
  const s = useStore()
  const waiting = s.recap().left.length
  const toReview = s.reviewItems()
  const scoped = toReview.filter((i) => inScope(i, s.settings.drill))
  const due = todaysItems(scoped, s.settings.drill.newPerDay, Date.now()).length

  const drills: { icon: IconName; name: string; note: string; ready: boolean; open: () => void }[] = [
    { icon: 'Recap', name: 'Recap', note: waiting ? `${plural(waiting, 'game')} to play through` : s.pending && !s.items().length ? 'Ready once your games are checked' : 'All caught up', ready: waiting > 0, open: () => go('Recap') },
    { icon: 'play', name: 'Drill', note: 'Your openings against likely replies', ready: true, open: () => drill('line') },
    { icon: 'Drill', name: 'Review', note: due ? `${due} due today` : scoped.length ? 'Done for today' : s.pending ? 'Ready once your games are checked' : toReview.length ? 'None in the openings you picked' : 'Nothing to review', ready: due > 0, open: () => drill('review') },
  ]
  // One drill stands out: the first with something to do.
  const first = drills.find((d) => d.ready)
  const places: [Tab, string][] = [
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
            <button key={d.name} className={`tile-button ${d === first ? 'primary' : ''}`} onClick={d.open}>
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
