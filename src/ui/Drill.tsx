import { useCallback, useEffect, useState } from 'react'
import { inScope, pickWeighted, reviewWeights, type Item } from '../core/model'
import { store, useStore } from '../services/store'
import type { Spot } from './App'
import { DrillPanel } from './DrillPanel'
import { FixDrill, useNewGames } from './FixDrill'
import { IconButton } from './Icon'
import { LineDrill } from './LineDrill'
import { Choice, Empty } from './parts'
import { PositionCard } from './PositionCard'
import { Sheet } from './Sheet'

export type Mode = 'fix' | 'review' | 'line'

export function Drill({ start, goToGames }: { start: Mode; goToGames: () => void }) {
  const s = useStore()
  const [mode, setMode] = useState<Mode>(start)
  const [from, setFrom] = useState<Spot | null>(null)
  const [options, setOptions] = useState(false)
  const fresh = useNewGames().positions.length

  if (!s.games.size)
    return (
      <Empty title="Nothing to drill yet">
        <p>Import your games to find the positions you get wrong.</p>
        <button className="primary" onClick={goToGames}>Import games</button>
      </Empty>
    )

  const playOn = (spot: Spot) => {
    setFrom(spot)
    setMode('line')
    scrollTo({ top: 0 })
  }
  return (
    <>
      <div className="bar-row">
        <Choice label="Drill mode" value={mode} set={(m) => { setFrom(null); setMode(m) }}
          options={[['fix', fresh ? `Last games (${fresh})` : 'Last games'], ['review', 'Review'], ['line', 'Play the line']]} />
        {mode !== 'fix' && <IconButton icon="options" label="Drill options" onClick={() => setOptions(true)} />}
      </div>
      {mode === 'fix' && <FixDrill playOn={playOn} />}
      {mode === 'review' && <ReviewDrill playOn={playOn} />}
      {mode === 'line' && <LineDrill key={from ? from.color + from.sans.join() : 'start'} from={from} leave={() => setFrom(null)} />}
      {options && mode !== 'fix' && (
        <Sheet title="Drill options" close={() => setOptions(false)}><DrillPanel mode={mode} /></Sheet>
      )}
    </>
  )
}

/** Positions from all your games, picked at random by weight. */
function ReviewDrill({ playOn }: { playOn: (spot: Spot) => void }) {
  const s = useStore()
  const d = s.settings.drill
  const scoped = s.items().filter((i) => inScope(i, d))
  const due = scoped.filter((i) => i.entry.card.due <= Date.now())
  const pool = d.dueOnly ? due : scoped
  const [current, setCurrent] = useState<{ item: Item; round: number } | null>(null)
  const [busy, setBusy] = useState(false)

  const next = useCallback((from: Item[], skip?: string) => {
    const { drill, threshold } = store.settings
    const others = from.filter((i) => i.entry.id !== skip)
    const options = others.length ? others : from
    const item = options[pickWeighted(reviewWeights(options, drill, threshold))]
    setCurrent((c) => (item ? { item, round: (c?.round ?? 0) + 1 } : null))
    setBusy(false)
  }, [])

  // Pick a position to start with, and again if the filters rule out the current one.
  // One you have already answered stays put until you move on.
  const id = current?.item.entry.id
  const answered = busy || (!!current && store.entries.get(current.item.entry.id)?.history.length !== current.item.entry.history.length)
  const fits = !!id && pool.some((i) => i.entry.id === id)
  useEffect(() => {
    if (!answered && !fits && (current || pool.length)) next(pool)
  }, [answered, fits, current, pool, next])

  if (!current)
    return (
      <Empty title={scoped.length ? 'Done for today' : 'No positions match'}>
        {scoped.length ? (
          <>
            <p>All {scoped.length} positions are scheduled for later.</p>
            <button className="primary" onClick={() => void s.saveDrill({ dueOnly: false })}>Practice ahead</button>
          </>
        ) : (
          <p>Change the color or opening in the options, or import more games.</p>
        )}
      </Empty>
    )

  return (
    <PositionCard key={current.round} item={current.item} playOn={playOn}
      top={`${due.length} due today`}
      onDone={() => setBusy(true)}
      onNext={() => next(pool, id)} />
  )
}
