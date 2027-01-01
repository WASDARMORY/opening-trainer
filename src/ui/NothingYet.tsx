import { useStore } from '../services/store'
import { Empty, plural } from './parts'

/** Stands in for a screen with nothing to show, and says what will change that. */
export function NothingYet({ importGames }: { importGames: () => void }) {
  const s = useStore()
  if (!s.games.size)
    return (
      <Empty title="Nothing here yet">
        <p>Import your games to find your opening mistakes.</p>
        <button className="primary" onClick={importGames}>Import games</button>
      </Empty>
    )
  if (s.working)
    return <Empty title="Checking your games"><p>This page fills in as each one is done.</p></Empty>
  if (s.pending)
    return (
      <Empty title="Your games aren't checked yet">
        <button className="primary" onClick={() => void s.analyze()}>Check now</button>
      </Empty>
    )
  if (!s.activeGames.length)
    return <Empty title="No games to use"><p>Settings leaves out every game you imported.</p></Empty>
  return <Empty title="No mistakes found" done><p>Your openings are holding up.</p></Empty>
}

/** Games left over when checking was paused or cut short. */
export function Unchecked({ floating }: { floating?: boolean }) {
  const s = useStore()
  if (!s.pending || s.working) return null
  return (
    <p className={`notice ${floating ? 'update' : ''}`}>
      <span>{plural(s.pending, 'game')} not checked yet</span>
      <button onClick={() => void s.analyze()}>Check now</button>
    </p>
  )
}
