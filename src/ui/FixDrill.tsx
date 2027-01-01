import { useState } from 'react'
import { sessionFor, type Session } from '../core/progress'
import { numbered } from '../core/position'
import { useStore } from '../services/store'
import type { Spot } from './App'
import { NothingYet } from './NothingYet'
import { Choice, Empty, plural } from './parts'
import { PositionCard } from './PositionCard'

/** Games since the last time you finished a "Last games" session. */
export function useNewGames(): Session {
  const s = useStore()
  const { fixedUpTo } = s.settings
  const games = fixedUpTo ? s.checkedGames.filter((g) => g.endTime > fixedUpTo) : []
  return live(sessionFor(games, (id) => s.entries.get(id)), new Set(s.items().map((i) => i.entry.id)))
}

/** Leaves out positions where the move you played has since become your own choice. */
const live = (session: Session, ids: Set<string>): Session => ({
  ...session, positions: session.positions.filter((p) => ids.has(p.id)),
})

type Scope = 'new' | '10' | '25'

export function FixDrill({ importGames, playOn, away }: { importGames: () => void; playOn: (spot: Spot) => void; away: boolean }) {
  const s = useStore()
  const fresh = useNewGames()
  const [picked, setPicked] = useState<Scope | null>(null)
  const scope: Scope = picked ?? (fresh.games.length ? 'new' : '10')
  const items = new Map(s.items().map((i) => [i.entry.id, i]))
  const session =
    scope === 'new'
      ? fresh
      : live(sessionFor(s.checkedGames.slice(0, Number(scope)), (id) => s.entries.get(id)), new Set(items.keys()))

  const [run, setRun] = useState<{ positions: Session['positions']; queue: string[]; fixed: number; round: number; upTo: number } | null>(null)
  const [first, setFirst] = useState(true)

  if (!s.checkedGames.length)
    return <NothingYet importGames={importGames} />

  const start = () =>
    setRun({
      positions: session.positions, queue: session.positions.map((p) => p.id), fixed: 0, round: 0,
      upTo: Math.max(...session.games.map((g) => g.endTime), s.settings.fixedUpTo),
    })

  const id = run?.queue.find((q) => items.has(q))
  const item = id ? items.get(id) : undefined
  const spot = run?.positions.find((p) => p.id === id)

  if (run && item && spot) {
    const total = run.positions.length
    const advance = () => {
      const rest = run.queue.slice(run.queue.indexOf(id!) + 1)
      // Anything you missed comes round again before the session ends.
      const queue = first ? rest : [...rest, id!]
      if (!queue.length) void s.saveSettings({ fixedUpTo: run.upTo })
      setRun({ ...run, queue, fixed: run.fixed + (first ? 1 : 0), round: run.round + 1 })
      setFirst(true)
    }
    return (
      <PositionCard key={run.round} item={item} game={spot.games[0]} playOn={playOn} away={away}
        top={`vs ${spot.games[0].opponent}`}
        steps={{ done: run.fixed, total, label: `${run.fixed} of ${total} fixed` }}
        onDone={setFirst} onNext={advance}
        nextLabel={run.queue.length === 1 && first ? 'Finish' : 'Next'} />
    )
  }

  if (run)
    return (
      <Empty title={`All ${run.positions.length} fixed`} done>
        <p>They'll come back in Review.</p>
        <button className="primary" onClick={() => setRun(null)}>Done</button>
      </Empty>
    )

  return (
    <section className="panel">
      <Choice label="Which games" value={scope} set={setPicked}
        options={[...(fresh.games.length ? [['new', 'New'] as [Scope, string]] : []), ['10', 'Last 10'], ['25', 'Last 25']]} />
      <h2>
        {session.withMistake
          ? `Mistakes in ${session.withMistake} of ${plural(session.games.length, 'game')}`
          : `No mistakes in ${plural(session.games.length, 'game')}`}
      </h2>
      {session.positions.length > 0 && (
        <>
          <ul className="plain rows">
            {session.positions.map((p) => {
              const i = items.get(p.id)!
              const m = p.games[0].analysis!.mistake!
              return (
                <li key={p.id}>
                  <span>
                    <strong>{numbered([m.san], m.ply)}</strong>
                    <span className="muted small">{plural(p.games.length, 'game')}{p.repeat && ' · drilled before'}</span>
                  </span>
                  <span className="muted small opening">{i.correction.opening}</span>
                </li>
              )
            })}
          </ul>
          <button className="primary" onClick={start}>Fix {plural(session.positions.length, 'position')}</button>
        </>
      )}
    </section>
  )
}
