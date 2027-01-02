import { useMemo, useState } from 'react'
import { openingsOf, type Item } from '../core/model'
import { numbered, START } from '../core/position'
import { purpose } from '../core/purpose'
import type { Color } from '../core/types'
import { useStore } from '../services/store'
import type { Spot } from './App'
import { keep, kept, useLayer } from './back'
import { Board } from './Board'
import { Icon } from './Icon'
import { NothingYet } from './NothingYet'
import { Choice, More, pct, plural, SOURCE, StatusTag, usePhone } from './parts'
import { LineMoves, MoreWhy, ownLine, useFlip, useWalk, useWhy, WalkBar, Why } from './Walk'

interface Props {
  /** A position to open at once, for someone coming from the list of games. */
  start: string
  /** An opening to show only the mistakes of. */
  only: { color: Color; family: string } | null
  importGames: () => void
  back: () => void
  open: (spot: Spot) => void
}

const PAGE = 30

interface Setup {
  color: Color | 'both'
  family: string
  /** Whether to list what you have learned, or null for whichever there is. */
  learned: boolean | null
  picked: string | null
  shown: number
}

export function Mistakes({ start, only, importGames, back, open }: Props) {
  const s = useStore()
  const [setup, setSetup] = useState<Setup>(() => kept<Setup>() ?? {
    color: only?.color ?? 'both', family: only?.family ?? '', learned: null, picked: start || null, shown: PAGE,
  })
  const { color, family, picked, shown } = setup
  const set = (change: Partial<Setup>) => setSetup((was) => ({ ...was, ...change }))
  const phone = usePhone()
  const layer = useLayer(() => set({ picked: null }))
  const all = s.items().filter((i) => color === 'both' || i.entry.color === color)
  const families = [...new Set(all.flatMap(openingsOf))].sort()
  const matching = all.filter((i) => !family || openingsOf(i).includes(family))
  const known = matching.filter((i) => i.status === 'known')
  const wanted = matching.find((i) => i.entry.id === picked)
  const learned = known.length > 0 && (setup.learned ?? (wanted ? wanted.status === 'known' : known.length === matching.length))
  const items = learned ? known : matching.filter((i) => i.status !== 'known')
  const item = items.find((i) => i.entry.id === picked) ?? (phone ? undefined : items[0])

  if (!s.items().length)
    return <NothingYet importGames={importGames} />

  const leave = (spot: Spot) => { keep({ ...setup, learned }); open(spot) }
  const pick = (id: string) => {
    if (phone) layer.enter()
    set({ picked: id })
    if (phone) scrollTo({ top: 0 })
  }

  // A phone shows either the list or one position, never both.
  if (phone && item)
    return (
      <>
        <div className="bar-row"><button className="crumb" onClick={start ? back : layer.leave}><Icon name="back" /> {start ? 'Games' : 'All mistakes'}</button></div>
        <Detail key={item.entry.id} item={item} open={leave} />
      </>
    )

  return (
    <>
      <div className="bar-row"><button className="crumb" onClick={back}><Icon name="back" /> {start ? 'Games' : only ? 'Progress' : 'Recap'}</button></div>
      <div className="bar-row">
        <Choice label="Color" value={color} set={(v) => set({ color: v, shown: PAGE })} options={[['both', 'Both'], ['w', 'White'], ['b', 'Black']]} />
        <select aria-label="Opening" value={families.includes(family) ? family : ''} onChange={(e) => set({ family: e.target.value, shown: PAGE })}>
          <option value="">All openings</option>
          {families.map((f) => <option key={f}>{f}</option>)}
        </select>
      </div>
      <div className="split list-first">
        <div className="side">
          {known.length > 0
            ? <Choice label="Progress" value={learned ? 'yes' : 'no'} set={(v) => set({ learned: v === 'yes', shown: PAGE })}
                options={[['no', `To learn (${matching.length - known.length})`], ['yes', `Learned (${known.length})`]]} />
            : <h2>{matching.length} to learn</h2>}
          {items.length > 1 && <p className="muted small">{!learned && 'Most important first. '}% is win chance lost.</p>}
          <ol className="list">
            {items.slice(0, shown).map((i) => (
              <li key={i.entry.id}>
                <button aria-pressed={i === item} onClick={() => pick(i.entry.id)}>
                  <span className="fix">
                    <s>{numbered([i.correction.mistakes[0].mistake.san], i.correction.ply)}</s>
                    <strong>{i.entry.san}</strong>
                    {i.status !== 'new' && !learned && <StatusTag status={i.status} />}
                  </span>
                  <span className="muted small opening">{i.correction.opening}</span>
                  <span className="price small">
                    <strong className="bad">−{Math.round(i.cost)}%</strong>
                    <span className="muted">{plural(i.times, 'game')}</span>
                  </span>
                </button>
              </li>
            ))}
            {!items.length && <li className="muted">{known.length ? 'Nothing left to learn here.' : 'Nothing matches.'}</li>}
          </ol>
          {items.length > shown && <button onClick={() => set({ shown: shown + 50 })}>Show more</button>}
        </div>
        {item && <Detail key={item.entry.id} item={item} open={leave} />}
      </div>
    </>
  )
}

/** One position: each move you got wrong and the one to play, with lines to play through. */
function Detail({ item, open }: { item: Item; open: (spot: Spot) => void }) {
  const s = useStore()
  const { entry, correction } = item
  const { key, color } = entry
  const { ply, mistakes } = correction
  const [shown, setShown] = useState(mistakes[0].mistake.uci)
  const bad = mistakes.find((m) => m.mistake.uci === shown)
  const does = useMemo(() => purpose(key, entry.uci), [key, entry.uci])
  const lead = mistakes[0].games[0].sans.slice(0, ply)
  const { why, moves } = useWhy(
    bad ? { color, key, ply, bad: shown, good: entry.uci, punish: bad.mistake.punish } : null,
  )
  const walk = useWalk(shown, START, [...lead, ...(bad ? moves : ownLine(entry, ply, s.settings.drill.lineMoves))], ply)
  const flip = useFlip()

  return (
    <div className="side sticky">
      <div className="stage">
        <Board flipped={flip.flipped} position={walk.keys[walk.at]} color={color} last={walk.ucis[walk.at - 1]}
          evalAt={s.settings.drill.evalBar ? walk.keys[walk.at] : null}
          arrows={walk.at !== ply ? [] : [
            ...mistakes.map((m) => ({ uci: m.mistake.uci, tone: 'bad' as const })),
            { uci: entry.uci, tone: 'good' as const },
          ]} />
        <WalkBar flip={flip} walk={walk} play={bad ? 'Show why' : 'Play it'} />
      </div>
      <section className="panel">
        <div className="bar-row">
          <Choice label="Move" value={shown} set={setShown} options={[
            ...mistakes.map((m) => [m.mistake.uci, `✗ ${m.mistake.san}`] as [string, string]),
            [entry.uci, `✓ ${entry.san}`],
          ]} />
          {bad && <strong className="bad">−{Math.round(bad.mistake.loss)}% win chance</strong>}
        </div>
        {bad ? <Why why={why} walk={walk} /> : (
          <>
            {does && <p className="reason">{does}</p>}
            <LineMoves walk={walk} />
          </>
        )}
        <More>
          {!bad && <p>{SOURCE[entry.source]}</p>}
          {bad && <MoreWhy why={why} walk={walk} model={item.model} />}
          <p>{correction.opening}</p>
          <p>{numbered(lead, 0)}</p>
          <p>In {pct(item.reach)} of your {color === 'w' ? 'White' : 'Black'} games. Missed {pct(item.missRate)} of the time.</p>
          {bad && (
            <p>
              Games:{' '}
              {bad.games.slice(0, 5).map((g, n) => (
                <span key={g.id}>
                  {n > 0 && ', '}
                  {g.url ? <a href={g.url} target="_blank" rel="noreferrer">{g.opponent}</a> : g.opponent}
                </span>
              ))}
              {bad.games.length > 5 && ` and ${bad.games.length - 5} more`}
            </p>
          )}
          <button onClick={() => open({ color, sans: lead })}>Choose a different move</button>
        </More>
      </section>
    </div>
  )
}
