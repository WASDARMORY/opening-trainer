import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { findOpenings, fullLength, GOOD_MOVES, groupLines, mostPlayed, pinnedFirst, type LineGroup } from '../core/lines'
import type { Gap } from '../core/coverage'
import { playedOpenings } from '../core/model'
import { entryId, numbered, play, START, turnOf } from '../core/position'
import type { Color } from '../core/types'
import { store, useStore } from '../services/store'
import type { Spot } from './App'
import { useLayer } from './back'
import { Builder, side, type Plan } from './Builder'
import { DrillHost } from './DrillHost'
import { Icon, IconButton } from './Icon'
import { LineDrill } from './LineDrill'
import { LineTiles, OpeningTile, PinButton, spotOf } from './LineTiles'
import { MiniBoard } from './MiniBoard'
import { Choice, OpeningName, pct, plural } from './parts'
import { Explore } from './Repertoire'

type Screen = { at: 'choose' } | { at: 'build'; plan: Plan } | { at: 'pick' } | { at: 'practice'; from: Spot[] } | { at: 'browse' }

const ANYWHERE: Spot = { color: 'w', sans: [] }

/** The repertoire page: the lines you built, by opening, and the way to add, practice and remove them. */
export function Lines() {
  const s = useStore()
  const [screen, setScreen] = useState<Screen | null>(null)
  const [undo, setUndo] = useState<(() => Promise<void>) | null>(null)
  const layer = useLayer(() => setScreen(null))
  const show = (next: Screen) => {
    if (!screen) layer.enter()
    setUndo(null)
    setScreen(next)
    scrollTo({ top: 0 })
  }
  const build = (plan: Plan) => show({ at: 'build', plan })
  const shelf = pinnedFirst(mostPlayed(groupLines(s.lines), s.activeGames), s.settings.pinned)
  const groups = shelf.filter((g) => g.lines.length)
  const practice = (from: Spot[]) => show({ at: 'practice', from })

  const crumb = (label: string, leave: () => void, beside?: ReactNode) => (
    <div className="bar-row"><button className="crumb" onClick={leave}><Icon name="back" /> {label}</button>{beside}</div>
  )
  if (screen?.at === 'practice')
    return (
      <DrillHost bar={(slot) => crumb('My lines', layer.leave, slot)}>
        <LineDrill from={screen.from} back={layer.leave} built />
      </DrillHost>
    )
  if (screen?.at === 'browse') return <Explore start={ANYWHERE} back={layer.leave} />
  if (screen)
    return (
      <>
        {crumb('My lines', layer.leave)}
        {screen.at === 'choose' ? <ChooseOpening pick={build} />
          : screen.at === 'pick' ? (
            <section className="panel">
              <h2>Practice lines</h2>
              <LineTiles groups={groups} practice={practice} />
            </section>
          )
          : <Builder plan={screen.plan} done={layer.leave} />}
      </>
    )

  const remove = async (id: string) => {
    const put = await s.removeLine(id)
    setUndo(() => put)
  }
  return (
    <>
      <section className="panel">
        <div>
          <h2>My lines</h2>
          <p className="muted small">
            {groups.length ? 'Your moves here are the answers in drills. Practice plays the opponent\'s too.'
              : `Pick an opening, then play both sides to about move ${GOOD_MOVES}. Your moves become the answers in drills. Practice a line to get your opponent's replies too.`}
          </p>
        </div>
        <div className="row even">
          {groups.length > 0 && <button className="primary" onClick={() => (groups.length > 1 ? show({ at: 'pick' }) : practice(groups.map(spotOf)))}>Practice lines</button>}
          <button className={groups.length ? '' : 'primary'} onClick={() => show({ at: 'choose' })}>Add lines</button>
        </div>
        {undo && (
          <p className="notice undo" role="status">
            <span>Line removed</span>
            <button className="quiet" onClick={() => { void undo(); setUndo(null) }}>Undo</button>
          </p>
        )}
      </section>
      {shelf.map((g) => <Group key={g.color + g.lead.join() + g.opening} group={g} build={build} remove={(id) => void remove(id)}
        practice={() => practice([spotOf(g)])} />)}
      <Gaps fill={(g) => build(planFor(g, groups))} />
      <button className="quiet" onClick={() => show({ at: 'browse' })}>Browse moves on the board</button>
    </>
  )
}

/** Where a new line from a gap goes: with the lines it branches off, or else on its own. */
function planFor({ color, sans, opening }: Gap, groups: LineGroup[]): Plan {
  const keys = [START]
  for (const san of sans) keys.push(play(keys.at(-1)!, san)!.key)
  const near = groups
    .filter((g) => g.color === color && g.lead.length < sans.length && g.lead.every((san, i) => san === sans[i]))
    .filter((g) => sans.every((san, i) => i < g.lead.length || turnOf(keys[i]) !== color || store.setMoves(color, keys[i]).some((m) => m.san === san)))
    .sort((a, b) => b.lead.length - a.lead.length)[0]
  // Without a move of yours on the way, there is no line to branch off yet.
  return near ? { color, opening: near.opening, lead: near.lead, sans, atEnd: true } : { color, opening, lead: sans, whole: true }
}

/** What to save next: the positions you reach most often with no move set. */
function Gaps({ fill }: { fill: (g: Gap) => void }) {
  const s = useStore()
  const [shown, setShown] = useState(3)
  const gaps = s.gaps()
  if (!gaps.length) return null
  return (
    <section className="panel" aria-label="Gaps">
      <div>
        <h2>Gaps</h2>
        <p className="muted small">Positions you reach most with no move set. Pick one to save a line.</p>
      </div>
      <ul className="plain openings-list">
        {gaps.slice(0, shown).map((g) => (
          <li key={entryId(g.color, g.key)}>
            <button onClick={() => fill(g)}>
              <strong>{numbered(g.sans, 0)}</strong>
              <span className="muted small">{g.opening}</span>
              <span className="muted small">As {side(g.color)} · {g.games ? plural(g.games, 'game') : 'Not in your games yet'} · about {pct(g.reach)} of the time</span>
            </button>
          </li>
        ))}
      </ul>
      {gaps.length > shown && <button onClick={() => setShown(shown + 10)}>Show more</button>}
    </section>
  )
}

function Group({ group: { color, opening, lead, lines }, build, practice, remove }: {
  group: LineGroup; build: (plan: Plan) => void; practice: () => void; remove: (id: string) => void
}) {
  return (
    <section className="panel" aria-label={`${opening} as ${side(color)}`}>
      <div className="opening-head">
        <MiniBoard sans={lead} color={color} />
        <div>
          <OpeningName name={opening} />
          <p className="muted small">{[`As ${side(color)}`, numbered(lead, 0)].filter(Boolean).join(' · ')}</p>
        </div>
        <PinButton pin={{ color, opening, lead }} />
      </div>
      {lines.length > 0 && <ul className="plain choices">
        {lines.map((l) => {
          const text = numbered(l.sans.slice(l.start), l.start)
          return (
            <li key={l.id}>
              <button className="link built" onClick={() => build({ color, opening, lead, sans: l.sans })}>{text}</button>
              {l.sans.length < fullLength(color, GOOD_MOVES) && (
                <button className="quiet" aria-label={`Extend ${text}`} onClick={() => build({ color, opening, lead, sans: l.sans, atEnd: true })}>Extend</button>
              )}
              <IconButton icon="close" label={`Remove ${text}`} onClick={() => remove(l.id)} />
            </li>
          )
        })}
      </ul>}
      <div className="row">
        {lines.length > 0 && <button onClick={practice}>Practice</button>}
        <button onClick={() => build({ color, opening, lead })}>Add a line</button>
      </div>
    </section>
  )
}

/** How many openings a search lists. */
const FOUND = 30

function ChooseOpening({ pick }: { pick: (plan: Plan) => void }) {
  const s = useStore()
  const [color, setColor] = useState<Color>('w')
  const [find, setFind] = useState('')
  /** Opening name to the moves that reach it. Large, so only loaded here. */
  const [starts, setStarts] = useState<Record<string, string> | null>(null)
  /** Main openings, those masters play most first. */
  const [ranks, setRanks] = useState<string[]>([])
  useEffect(() => {
    void Promise.all([import('../data/starts.json'), import('../data/ranks.json')]).then(([all, order]) => {
      setRanks(order.default)
      setStarts(all.default)
    }).catch(() => {})
  }, [])

  const names = useMemo(() => Object.keys(starts ?? {}), [starts])
  const found = useMemo(() => findOpenings(names, find), [names, find])
  const played = new Map(playedOpenings(s.activeGames, color).filter((o) => starts?.[o.family]).map((o) => [o.family, o.games]))
  const pinned = s.settings.pinned.filter((p) => p.color === color && starts?.[p.opening] === p.lead.join(' ')).map((p) => p.opening)
  // Variations are too many to list, so those take a search.
  const lists: [string, string[]][] = find.trim()
    ? [['', found.slice(0, FOUND)]]
    : [
      ['Pinned', pinned],
      ['Your most played', [...played.keys()].filter((o) => !pinned.includes(o))],
      [played.size ? 'Others, most played first' : 'Most played first', ranks.filter((o) => !played.has(o) && !pinned.includes(o))],
    ]

  // Pinning adds a picture at the top. Scroll along, so the ones you are looking at stay put.
  const all = useRef<HTMLElement>(null)
  const was = useRef({ pins: '', top: 0 })
  const pins = [color, find, ...pinned].join('|')
  useLayoutEffect(() => {
    const top = () => (all.current?.lastElementChild?.getBoundingClientRect().top ?? 0) + scrollY
    const before = was.current
    was.current = { pins, top: top() }
    const same = before.pins.split('|').slice(0, 2).join() === `${color},${find}`
    if (same && before.pins !== pins && before.top - scrollY < 0) scrollBy(0, was.current.top - before.top)
  })

  return (
    <section className="panel choose" ref={all}>
      <h2>Choose an opening</h2>
      <p className="muted small">You set the moves that come after it, not the opening's own. Search to start from a variation, or pin openings to keep them at the top.</p>
      <div className="bar-row">
        <Choice label="Color" value={color} options={[['w', 'White'], ['b', 'Black']]} set={setColor} />
        <input type="search" aria-label="Find an opening" placeholder="Opening or variation" value={find} enterKeyHint="search"
          autoCorrect="off" onChange={(e) => setFind(e.target.value)} />
      </div>
      {starts && lists.map(([title, list]) => list.length > 0 && (
        <div key={title}>
          {title && <h3 className="muted small">{title}</h3>}
          <div className="opening-tiles">
            {list.map((name) => {
              const sans = starts[name].split(' ')
              const games = played.get(name)
              return (
                <div key={name} className="opening-slot">
                  <OpeningTile name={name} sans={sans} color={color} note={games ? plural(games, 'game') : undefined} pick={() => pick({ color, opening: name, lead: sans })} />
                  <PinButton pin={{ color, opening: name, lead: sans }} />
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {starts && find.trim() && !found.length && <p className="muted">No opening by that name.</p>}
      {found.length > FOUND && <p className="muted small">Type more of the name to see others.</p>}
    </section>
  )
}
