import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { doneToday, inScope, pickWeighted, reviewWeights, scoreToday, todaysItems, type Item } from '../core/model'
import { store, useStore } from '../services/store'
import type { Spot } from './App'
import { useLayer } from './back'
import { DrillHost } from './DrillHost'
import { DrillPanel } from './DrillPanel'
import { DrillSetup } from './DrillSetup'
import { Icon, IconButton } from './Icon'
import { LineDrill } from './LineDrill'
import { NothingYet } from './NothingYet'
import { Empty, plural, when } from './parts'
import { PositionCard } from './PositionCard'
import { Sheet } from './Sheet'

export type Mode = 'review' | 'line'

/** A drill under way. */
type Running = { review: true; ahead: boolean } | { line: true; built: Spot[] | null }

/** One drill: openings against likely replies, or a review of your mistakes and saved moves. */
export function Drill({ mode, importGames, back: leave, playLine }: { mode: Mode; importGames: () => void; /** Leaves for the screen it was opened from. */ back?: () => void; playLine: () => void }) {
  const s = useStore()
  const [running, setRunning] = useState<Running | null>(null)
  const [from, setFrom] = useState<Spot | null>(null)
  const [options, setOptions] = useState(false)
  const runLayer = useLayer(() => setRunning(null))
  const fromLayer = useLayer(() => setFrom(null))

  if (!s.games.size && !s.lines.length)
    return <NothingYet importGames={importGames} />

  const run = (next: Running) => {
    runLayer.enter()
    setRunning(next)
    scrollTo({ top: 0 })
  }
  const playOn = (spot: Spot) => {
    fromLayer.enter()
    setFrom(spot)
    scrollTo({ top: 0 })
  }
  const back = fromLayer.leave
  const panel = from || (running && 'line' in running) ? 'line' : 'review'
  // There is room for the sign in the bar once something is on the board.
  const beside = !!from || !!running
  const bar = (slot: ReactNode) => (
    <>
      <div className="bar-row">
        {from ? (
          <button className="crumb" onClick={back}><Icon name="back" /> Review</button>
        ) : running ? (
          <button className="crumb" onClick={runLayer.leave}><Icon name="back" /> {mode === 'line' ? 'Drills' : 'Review'}</button>
        ) : leave && (
          <button className="crumb" onClick={leave}><Icon name="back" /> Recap</button>
        )}
        {beside && slot}
        {beside && <IconButton icon="options" label="Drill options" className={s.settings.drill.openings.length ? 'filtered' : ''} onClick={() => setOptions(true)} />}
      </div>
      {!beside && slot}
    </>
  )
  return (
    <DrillHost bar={bar}>
      {!running && (
        <DrillSetup mode={mode} importGames={importGames} practice={(built) => run({ line: true, built })}
          start={(ahead = false) => run(mode === 'line' ? { line: true, built: null } : { review: true, ahead })} />
      )}
      {/* The drill you left to play on waits where it was. */}
      {running && 'review' in running && (
        <ReviewDrill importGames={importGames} playOn={playOn} away={!!from} startAhead={running.ahead} playLine={playLine} />
      )}
      {running && 'line' in running && <LineDrill from={running.built} back={runLayer.leave} built={!!running.built} />}
      {from && <LineDrill key={from.color + from.sans.join()} from={[from]} back={back} />}
      {options && (
        <Sheet title="Drill options" close={() => setOptions(false)}><DrillPanel mode={panel} /></Sheet>
      )}
    </DrillHost>
  )
}

/** Mistakes from all your games and moves from your lines, picked at random by weight. */
function ReviewDrill({ importGames, playOn, away, startAhead, playLine }: { importGames: () => void; playOn: (spot: Spot) => void; away: boolean; startAhead: boolean; playLine: () => void }) {
  const s = useStore()
  const d = s.settings.drill
  const scoped = s.reviewItems().filter((i) => inScope(i, d))
  const due = todaysItems(scoped, d.newPerDay, Date.now())
  /** Carrying on past what is due, for this visit only. */
  const [ahead, setAhead] = useState(startAhead)
  const pool = d.dueOnly && !ahead ? due : scoped
  const [current, setCurrent] = useState<{ item: Item; round: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const done = doneToday(scoped, Date.now())
  const today = scoreToday(scoped, Date.now())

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

  if (!s.reviewItems().length) return <NothingYet importGames={importGames} />
  if (!current)
    return (
      <Empty title={scoped.length ? 'Done for today' : 'No positions match'} done={scoped.length > 0}>
        {scoped.length ? (
          <>
            {today.right > 0 && <p><strong>{today.right} of {plural(today.drilled, 'position')} right first time.</strong></p>}
            <p>{scoped.some((i) => !i.entry.history.length) ? 'New positions tomorrow.' : `Next one ${when(Math.min(...scoped.map((i) => i.entry.card.due)))}.`}</p>
            <div className="row">
              <button onClick={() => setAhead(true)}>Keep going</button>
              <button onClick={playLine}>Practice a line</button>
            </div>
          </>
        ) : (
          <>
            <p>{d.openings.length ? 'Nothing to review in the openings you picked.' : 'Change the color in the options, or import more games.'}</p>
            {d.openings.length > 0 && (
              <div className="row">
                <button className="primary" onClick={playLine}>Practice a line</button>
                <button onClick={() => void s.saveDrill({ openings: [] })}>Play all openings</button>
              </div>
            )}
          </>
        )}
      </Empty>
    )

  return (
    <PositionCard key={current.round} item={current.item} playOn={playOn} away={away}
      top={pool === due ? `${due.length} left today` : 'Extra practice'}
      steps={pool === due ? { done, total: done + due.length, label: `${done} of ${done + due.length} done today` } : undefined}
      onDone={() => setBusy(true)}
      onNext={() => next(pool, id)} />
  )
}
