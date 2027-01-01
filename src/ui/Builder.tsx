import { Chess } from 'chess.js'
import { useEffect, useState } from 'react'
import { BUILD_MOVES, fullLength, lineId } from '../core/lines'
import { replyOdds } from '../core/model'
import { fenOf, play, START, turnOf } from '../core/position'
import type { Color } from '../core/types'
import { store, useStore } from '../services/store'
import { Board } from './Board'
import { LiveLines, MoveCheck, useLive } from './LiveEngine'
import { focus, OddsTable, OpeningName, plural, Switch } from './parts'
import { LineMoves, useWalk, WalkBar } from './Walk'

export const side = (c: Color) => (c === 'w' ? 'White' : 'Black')

/** An opening to build a line from, with the moves to show first when it is one you already have. */
export interface Plan {
  color: Color
  opening: string
  lead: string[]
  sans?: string[]
  /** Open at the end of those moves, ready to save, not at the start. */
  atEnd?: boolean
}

/** Play both sides from an opening to the full length, then save it. */
export function Builder({ plan: { color, opening, lead, sans: saved, atEnd }, done }: { plan: Plan; done: () => void }) {
  const s = useStore()
  const { evalBar, liveEngine, publicGames } = s.settings.drill
  const [sans, setSans] = useState(saved ?? lead)
  const [, redraw] = useState(0)
  const start = lead.length
  const walk = useWalk('build', START, sans, start, atEnd ? sans.length : start)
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
