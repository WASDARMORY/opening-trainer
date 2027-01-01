import { Chess } from 'chess.js'
import { useEffect, useMemo, useState } from 'react'
import { BUILD_MOVES, findOpenings, fullLength, groupLines, lineId, POPULAR, type LineGroup } from '../core/lines'
import { playedOpenings, replyOdds } from '../core/model'
import { fenOf, numbered, play, START, turnOf } from '../core/position'
import type { Color } from '../core/types'
import { store, useStore } from '../services/store'
import type { Spot } from './App'
import { useLayer } from './back'
import { Board } from './Board'
import { Icon, IconButton } from './Icon'
import { LineDrill } from './LineDrill'
import { LiveLines, MoveCheck, useLive } from './LiveEngine'
import { Choice, focus, OddsTable, OpeningName, plural, Switch } from './parts'
import { LineMoves, useWalk, WalkBar } from './Walk'

const side = (c: Color) => (c === 'w' ? 'White' : 'Black')

/** An opening to build a line from, with the moves to show first when it is one you already have. */
interface Plan {
  color: Color
  opening: string
  lead: string[]
  sans?: string[]
}

type Screen = { at: 'choose' } | { at: 'build'; plan: Plan } | { at: 'practice'; from: Spot }

/** The lines you built, by opening, and the way to add, practice and remove them. */
export function Lines({ back }: { back: () => void }) {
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
  const groups = groupLines(s.lines)

  const crumb = (label: string, leave: () => void) => (
    <div className="bar-row"><button className="crumb" onClick={leave}><Icon name="back" /> {label}</button></div>
  )
  if (screen)
    return (
      <>
        {crumb('My lines', layer.leave)}
        {screen.at === 'choose' ? <ChooseOpening pick={build} />
          : screen.at === 'build' ? <Builder plan={screen.plan} done={layer.leave} />
          : <LineDrill from={screen.from} back={layer.leave} built />}
      </>
    )

  const remove = async (id: string) => {
    const put = await s.removeLine(id)
    setUndo(() => put)
  }
  return (
    <>
      {crumb('Repertoire', back)}
      <section className="panel">
        <div>
          <h2>My lines</h2>
          <p className="muted small">
            {groups.length ? 'The set moves for both sides in your drills.'
              : `Pick an opening, then play both sides to move ${BUILD_MOVES}. Your moves become the answers in drills, and your opponent's the replies you get.`}
          </p>
        </div>
        <div className="row"><button className={groups.length ? '' : 'primary'} onClick={() => show({ at: 'choose' })}>{groups.length ? 'Add an opening' : 'Choose an opening'}</button></div>
        {undo && (
          <p className="notice undo" role="status">
            <span>Line removed</span>
            <button className="quiet" onClick={() => { void undo(); setUndo(null) }}>Undo</button>
          </p>
        )}
      </section>
      {groups.map((g) => <Group key={g.color + g.lead.join()} group={g} build={build} remove={(id) => void remove(id)}
        practice={() => show({ at: 'practice', from: { color: g.color, sans: g.lead } })} />)}
    </>
  )
}

function Group({ group: { color, opening, lead, lines }, build, practice, remove }: {
  group: LineGroup; build: (plan: Plan) => void; practice: () => void; remove: (id: string) => void
}) {
  return (
    <section className="panel" aria-label={`${opening} as ${side(color)}`}>
      <div>
        <OpeningName name={opening} />
        <p className="muted small">As {side(color)} · {numbered(lead, 0)}</p>
      </div>
      <ul className="plain choices">
        {lines.map((l) => {
          const text = numbered(l.sans.slice(l.start), l.start)
          return (
            <li key={l.id}>
              <button className="link built" onClick={() => build({ color, opening, lead, sans: l.sans })}>{text}</button>
              <IconButton icon="close" label={`Remove ${text}`} onClick={() => remove(l.id)} />
            </li>
          )
        })}
      </ul>
      <div className="row">
        <button className="primary" onClick={practice}>Practice</button>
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
  useEffect(() => {
    void import('../data/starts.json').then((m) => setStarts(m.default)).catch(() => {})
  }, [])

  const names = useMemo(() => Object.keys(starts ?? {}), [starts])
  const found = useMemo(() => findOpenings(names, find), [names, find])
  const yours = playedOpenings(s.activeGames, color).map((o) => o.family).filter((o) => starts?.[o]).slice(0, 6)
  const lists: [string, string[]][] = find.trim()
    ? [['', found.slice(0, FOUND)]]
    : [['You play', yours], [yours.length ? 'Also popular' : 'Popular', POPULAR[color].filter((o) => !yours.includes(o))]]

  return (
    <section className="panel">
      <h2>Choose an opening</h2>
      <p className="muted small">You set the moves that come after it, not the opening's own.</p>
      <div className="bar-row">
        <Choice label="Color" value={color} options={[['w', 'White'], ['b', 'Black']]} set={setColor} />
        <input type="search" aria-label="Find an opening" placeholder="Any opening" value={find} enterKeyHint="search"
          autoCorrect="off" onChange={(e) => setFind(e.target.value)} />
      </div>
      {starts && lists.map(([title, list]) => list.length > 0 && (
        <div key={title}>
          {title && <h3 className="muted small">{title}</h3>}
          <ul className="plain openings-list">
            {list.map((name) => (
              <li key={name}>
                <button onClick={() => pick({ color, opening: name, lead: starts[name].split(' ') })}>
                  <strong>{name}</strong>
                  <span className="muted small">{numbered(starts[name].split(' '), 0)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {starts && find.trim() && !found.length && <p className="muted">No opening by that name.</p>}
      {found.length > FOUND && <p className="muted small">Type more of the name to see others.</p>}
    </section>
  )
}

/** Play both sides from an opening to the full length, then save it. */
function Builder({ plan: { color, opening, lead, sans: saved }, done }: { plan: Plan; done: () => void }) {
  const s = useStore()
  const { evalBar, liveEngine, publicGames } = s.settings.drill
  const [sans, setSans] = useState(saved ?? lead)
  const [, redraw] = useState(0)
  const start = lead.length
  const walk = useWalk('build', START, sans, start)
  const { at, keys, ucis } = walk
  const key = keys[at]
  const yours = turnOf(key) === color
  const end = fullLength(color)
  const full = (ply: number) => ply >= end || (ply > start && new Chess(fenOf(keys[ply])).isGameOver())
  const over = full(at)
  const playing = at >= start && !over
  const following = liveEngine && playing
  const live = useLive(key, following)
  const line = { color, opening, start, sans: walk.sans }
  const have = s.lines.some((l) => l.id === lineId(line))
  const set = s.setMoves(color, key)

  const wantPublic = !yours && !over && publicGames
  useEffect(() => {
    if (wantPublic) void store.getPublic(key).then(() => redraw((n) => n + 1)).catch(() => {})
  }, [key, wantPublic])

  // Your latest move is rated, so you know before you set it. It stays your choice.
  const mine = [at - 1, at - 2].find((i) => i >= start && turnOf(keys[i]) === color)
  const add = (move: string) => {
    const m = play(key, move)
    if (!m) return
    if (sans[at] !== m.san) setSans([...sans.slice(0, at), m.san])
    walk.go(at + 1, true)
  }
  const again = () => {
    setSans(lead)
    walk.go(start)
    scrollTo({ top: 0 })
  }

  const games = [...(s.model(color).nodes.get(key)?.moves.values() ?? [])].sort((a, b) => b.games - a.games)
  const odds = yours || over ? [] : replyOdds(s.model(color), key, s.publicLookup, s.settings.drill)
  const choices = [...new Map([...set, ...games.slice(0, 4)].map((m) => [m.uci, m.san]))]

  return (
    <div className="split">
      <div className="stage">
        <Board position={key} color={color} last={ucis[at - 1]} evalAt={evalBar ? key : null} live={following ? live : undefined}
          onMove={playing ? add : undefined} />
        <WalkBar walk={walk}>{!playing ? '' : yours ? 'Your move' : "Opponent's move"}</WalkBar>
      </div>
      <section className="panel drill">
        {over && (have ? (
          <>
            <p className="verdict good" role="status"><strong>Line saved</strong></p>
            <div className="row">
              <button className="primary" ref={focus} onClick={again}>Add another</button>
              <button onClick={done}>Done</button>
            </div>
          </>
        ) : (
          <div className="row"><button className="primary" ref={focus} onClick={() => void s.addLine(line)}>Save line</button></div>
        ))}
        {mine !== undefined && !(over && have) && (
          <MoveCheck position={keys[mine]} uci={ucis[mine]} san={walk.sans[mine]} check={liveEngine} takeBack={() => walk.go(mine)} />
        )}
        {playing && (
          <div>
            <div className="bar-row">
              <Switch label="Stockfish" on={liveEngine} set={(on) => void s.saveDrill({ liveEngine: on })} />
              {live && live.depth > 0 && <span className="muted small">Depth {live.depth}{live.done ? '' : '…'}</span>}
            </div>
            {liveEngine && <LiveLines position={key} ply={at} live={live} onPick={add} />}
          </div>
        )}
        <div>
          <OpeningName name={opening} />
          <p className="muted small">As {side(color)} · {over ? `All ${BUILD_MOVES} moves` : `Move ${Math.floor(at / 2) + 1} of ${BUILD_MOVES}`}</p>
        </div>
        <LineMoves walk={walk} />
        {playing && !yours && (
          <>
            {set.length > 0 && <p className="small">Already in your lines: {set.map((m) => m.san).join(', ')}</p>}
            {odds.length > 0 ? <OddsTable odds={odds} onPick={add} /> : <p className="muted">Play any reply for your opponent.</p>}
          </>
        )}
        {playing && yours && (choices.length ? (
          <ul className="plain choices">
            {choices.map(([move, san]) => {
              const count = games.find((m) => m.uci === move)?.games
              return (
                <li key={move}>
                  <button className="link" onClick={() => add(move)}>{san}</button>
                  {count && <span className="muted small">{plural(count, 'game')}</span>}
                  {set.some((m) => m.uci === move) && <span className="tag known">Your line</span>}
                </li>
              )
            })}
          </ul>
        ) : <p className="muted">Play the move you want to learn.</p>)}
      </section>
    </div>
  )
}
