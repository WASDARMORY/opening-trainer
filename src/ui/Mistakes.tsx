import { useMemo, useState } from 'react'
import { openingsOf, type Item } from '../core/model'
import { numbered, START } from '../core/position'
import { purpose } from '../core/purpose'
import type { Color } from '../core/types'
import { useStore } from '../services/store'
import type { Spot } from './App'
import { useLayer } from './back'
import { Board } from './Board'
import { Icon } from './Icon'
import { Choice, Empty, More, pct, plural, SOURCE, StatusTag, usePhone } from './parts'
import { LineMoves, MoreWhy, ownLine, useWalk, useWhy, WalkBar, Why } from './Walk'

interface Props {
  /** A position to open at once, for someone coming from the list of games. */
  start: string
  /** An opening to show only the mistakes of. */
  only: { color: Color; family: string } | null
  back: () => void
  open: (spot: Spot) => void
}

export function Mistakes({ start, only, back, open }: Props) {
  const s = useStore()
  const [color, setColor] = useState<Color | 'both'>(only?.color ?? 'both')
  const [family, setFamily] = useState(only?.family ?? '')
  const phone = usePhone()
  const [picked, setPicked] = useState<string | null>(start || null)
  const layer = useLayer(() => setPicked(null))
  const all = s.items().filter((i) => color === 'both' || i.entry.color === color)
  const families = [...new Set(all.flatMap(openingsOf))].sort()
  const items = all.filter((i) => !family || openingsOf(i).includes(family))
  const item = items.find((i) => i.entry.id === picked) ?? (phone ? undefined : items[0])

  if (!s.items().length)
    return (
      <Empty title="No mistakes yet">
        <p>{s.games.size ? 'Your games are still being checked, or your openings are holding up.' : 'Import your games to find them.'}</p>
      </Empty>
    )

  const pick = (id: string) => {
    if (phone) layer.enter()
    setPicked(id)
    if (phone) scrollTo({ top: 0 })
  }

  // A phone shows either the list or one position, never both.
  if (phone && item)
    return (
      <>
        <div className="bar-row"><button className="crumb" onClick={start ? back : layer.leave}><Icon name="back" /> {start ? 'Games' : 'All mistakes'}</button></div>
        <Detail key={item.entry.id} item={item} open={open} />
      </>
    )

  return (
    <>
      <div className="bar-row">
        <Choice label="Color" value={color} set={setColor} options={[['both', 'Both'], ['w', 'White'], ['b', 'Black']]} />
        <select aria-label="Opening" value={families.includes(family) ? family : ''} onChange={(e) => setFamily(e.target.value)}>
          <option value="">All openings</option>
          {families.map((f) => <option key={f}>{f}</option>)}
        </select>
      </div>
      <div className="split list-first">
        <ol className="list">
          {items.map((i) => (
            <li key={i.entry.id}>
              <button aria-pressed={i === item} onClick={() => pick(i.entry.id)}>
                <span className="fix">
                  <s>{numbered([i.correction.mistakes[0].mistake.san], i.correction.ply)}</s>
                  <strong>{i.entry.san}</strong>
                  {i.status !== 'new' && <StatusTag status={i.status} />}
                </span>
                <span className="muted small opening">{i.correction.opening}</span>
                <span className="small">{plural(i.times, 'game')} · −{Math.round(i.cost)}% win chance</span>
              </button>
            </li>
          ))}
          {!items.length && <li className="muted">Nothing matches.</li>}
        </ol>
        {item && <Detail key={item.entry.id} item={item} open={open} />}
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

  return (
    <div className="side sticky">
      <div className="stage">
        <Board position={walk.keys[walk.at]} color={color} last={walk.ucis[walk.at - 1]}
          evalAt={s.settings.drill.evalBar ? walk.keys[walk.at] : null}
          arrows={walk.at !== ply ? [] : [
            ...mistakes.map((m) => ({ uci: m.mistake.uci, tone: 'bad' as const })),
            { uci: entry.uci, tone: 'good' as const },
          ]} />
        <WalkBar walk={walk} play={bad ? 'Show why' : 'Play it'} />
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
          {bad?.mistake.kind === 'drift' && <p>The biggest of several small slips that added up.</p>}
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
          <button onClick={() => open({ color, sans: lead })}>Open in repertoire</button>
        </More>
      </section>
    </div>
  )
}
