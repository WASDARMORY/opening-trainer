import { groupLines, mostPlayed, pinnedFirst } from '../core/lines'
import { inScope, todaysItems } from '../core/model'
import { useStore } from '../services/store'
import type { Spot } from './App'
import { DrillPanel } from './DrillPanel'
import { LineTiles } from './LineTiles'
import { NothingYet } from './NothingYet'
import { plural } from './parts'

/** What a drill will run, and the options for it. Nothing starts until you say so. */
export function DrillSetup({ mode, start, practice, importGames }: {
  mode: 'review' | 'line'
  /** Pass true to carry on past what is due today. */
  start: (ahead?: boolean) => void
  practice: (from: Spot[]) => void
  importGames: () => void
}) {
  const s = useStore()
  const d = s.settings.drill
  if (mode === 'review' && !s.reviewItems().length) return <NothingYet importGames={importGames} />

  const scoped = s.reviewItems().filter((i) => inScope(i, d))
  const due = todaysItems(scoped, d.newPerDay, Date.now()).length
  const groups = mode === 'line' ? pinnedFirst(mostPlayed(groupLines(s.lines), s.activeGames), s.settings.pinned).filter((g) => g.lines.length) : []
  const title = mode === 'line' ? 'Drill your openings'
    : !scoped.length ? 'Nothing to review'
    : !d.dueOnly ? plural(scoped.length, 'position')
    : due ? `${due} due today` : 'Done for today'
  const about = mode === 'line' ? `Starts from an opening you come across, the usual ones most often, and plays likely replies to move ${d.lineMoves}.`
    : scoped.length ? scoped.every((i) => i.saved) ? 'Find the moves you saved in your lines.'
      : scoped.some((i) => i.saved) ? 'Find a better move where you went wrong, and the moves in your lines.' : 'Find a better move where you went wrong.'
    : d.openings.length ? 'None in the openings you picked.' : 'None with this color.'

  return (
    <>
      <section className="panel setup">
        <div>
          <h2>{title}</h2>
          <p className="muted small">{about}</p>
          {mode === 'line' && s.rating && <p className="small">Your rating: <strong>{s.rating.value}</strong>{s.publicReady && <>. They play like <strong>{s.publicBand}</strong> on Lichess.</>}</p>}
        </div>
        {(mode === 'line' || !d.dueOnly || due > 0) && scoped.length + (mode === 'line' ? 1 : 0) > 0
          ? <button className="primary" onClick={() => start()}>Start</button>
          : scoped.length > 0 && <button onClick={() => start(true)}>Practice more</button>}
      </section>
      {groups.length > 0 && (
        <section className="panel" aria-label="My lines">
          <h2>My lines</h2>
          <LineTiles groups={groups} practice={practice} />
        </section>
      )}
      <section className="panel" aria-label="Options"><DrillPanel mode={mode} /></section>
    </>
  )
}
