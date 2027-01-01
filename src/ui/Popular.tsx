import { useEffect, useRef, useState } from 'react'
import { TOLERANCE, winPct } from '../core/analyze'
import { candidates, crowd, ENOUGH, pickOf, type Record } from '../core/popular'
import { play } from '../core/position'
import type { Color, Live, PublicMove } from '../core/types'
import { store, useStore } from '../services/store'
import { More, pct, plural } from './parts'

/** Wait this long before asking Lichess, so stepping through moves doesn't look up every one. */
const SETTLE = 300

interface Found {
  near?: PublicMove[]
  masters?: PublicMove[]
  busy: boolean
  retry: () => void
}

/** What players near your rating, and masters, do in a position. */
function usePublic(key: string): Found {
  const s = useStore()
  const [asked, setAsked] = useState({ key: '', done: false })
  const [tries, setTries] = useState(0)
  const near = s.publicLookup(key)
  const masters = s.mastersLookup(key)
  const { lichessToken } = s.settings
  useEffect(() => {
    let current = true
    setAsked({ key, done: false })
    const timer = setTimeout(() => {
      const look = { results: true, soon: true }
      void Promise.all([store.getPublic(key, false, look), store.getPublic(key, true, look)])
        .catch(() => {})
        .then(() => current && setAsked({ key, done: true }))
    }, SETTLE)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [key, lichessToken, tries])
  const retry = () => {
    store.retryPublic()
    setTries((n) => n + 1)
  }
  return { near, masters, busy: asked.key !== key || !asked.done, retry }
}

/** What each move costs by Stockfish. The ones it isn't showing are checked one at a time. */
function useCosts(key: string, ucis: string[], live: Live | null, on: boolean): Map<string, number> {
  const [, redraw] = useState(0)
  const checked = useRef(new Map<string, number>())
  const costs = new Map<string, number>()
  const lines = live?.key === key ? live.lines : []
  if (on)
    for (const uci of ucis) {
      const line = lines.find((l) => l.uci === uci)
      const loss = line ? Math.max(0, winPct(lines[0]) - winPct(line)) : (store.liveJudgement(key, uci)?.loss ?? checked.current.get(`${key}|${uci}`))
      if (loss !== undefined) costs.set(uci, loss)
    }
  // Wait for the live lines first, as they cover the best moves.
  const missing = on && lines.length ? ucis.filter((u) => !costs.has(u)).join() : ''
  useEffect(() => {
    if (!missing) return
    let current = true
    void (async () => {
      for (const uci of missing.split(',')) {
        const j = await store.judge(key, uci).catch(() => null)
        if (j) checked.current.set(`${key}|${uci}`, j.loss)
        if (!current) return
        if (j) redraw((n) => n + 1)
      }
    })()
    return () => {
      current = false
    }
  }, [key, missing])
  return costs
}

const Cost = ({ loss, best }: { loss?: number; best: boolean }) => {
  if (loss === undefined) return <span className="muted">…</span>
  if (best) return <span className="win">Best</span>
  if (loss < TOLERANCE) return <span className="win">Good</span>
  return <span className={loss >= store.settings.threshold ? 'bad' : ''}>−{Math.round(loss)}%</span>
}

function Group({ record: r, who }: { record?: Record; who: string }) {
  if (!r) return <td className="crowd muted">–</td>
  const { results } = r
  const label = `${who}: ${pct(r.share)} play it, ${plural(r.games, 'game')}` +
    (results ? `. Won ${pct(results.won)}, drew ${pct(results.drew)}, lost ${pct(results.lost)}` : '')
  return (
    <td className="crowd" title={label}>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">
        {pct(r.share)}
        {results ? (
          <>
            <span className="wdl"><i style={{ width: `${results.won * 100}%` }} /><i style={{ width: `${results.drew * 100}%` }} /><i style={{ width: `${results.lost * 100}%` }} /></span>
            <small>won {pct(results.won)}</small>
          </>
        ) : r.games < ENOUGH && <small>few games</small>}
      </span>
    </td>
  )
}

/** Your options in a position: how sound each move is, and how it works out for people. */
export function MoveChoices({ position, color, live, check, onPick }: {
  position: string
  color: Color
  live: Live | null
  /** Whether Stockfish may rate the moves. */
  check: boolean
  onPick: (uci: string) => void
}) {
  const s = useStore()
  const { near, masters, busy, retry } = usePublic(position)
  const best = check && live?.key === position ? live.lines : []
  const rows = candidates({
    set: s.setMoves(color, position),
    own: [...(s.model(color).nodes.get(position)?.moves.values() ?? [])],
    engine: best.flatMap((l) => {
      const m = play(position, l.uci)
      return m ? [{ uci: l.uci, san: m.san }] : []
    }),
    near, masters,
  })
  const costs = useCosts(position, rows.map((r) => r.uci), live, check)
  const level = near?.length ? crowd(near, color) : undefined
  const top = masters?.length ? crowd(masters, color) : undefined
  const picks = new Map(rows.map((r) => [r.uci, pickOf(r.uci, costs.get(r.uci), level, top)]))

  const gone = !busy && !level && !top && s.publicReady && !s.publicNotice
  return (
    <div className="popular">
      <h3>Your options</h3>
      {rows.length ? (
        <table>
          <thead>
            <tr>
              <th>Move</th>
              {check && <th>Stockfish</th>}
              {level && <th>Your level</th>}
              {top && <th>Masters</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.uci}>
                <td>
                  <button className="link" onClick={() => onPick(r.uci)}>{r.san}</button>
                  {picks.get(r.uci) === 'good' && <span className="tag known">Good pick</span>}
                  {picks.get(r.uci) === 'risky' && <span className="tag risky">Risky, but works</span>}
                  {r.set && <span className="tag">Your line</span>}
                  {r.own > 0 && <small className="muted">You: {plural(r.own, 'game')}</small>}
                </td>
                {check && <td className="cost"><Cost loss={costs.get(r.uci)} best={r.uci === best[0]?.uci} /></td>}
                {level && <Group record={level.moves.get(r.uci)} who="Your level" />}
                {top && <Group record={top.moves.get(r.uci)} who="Masters" />}
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">Play the move you want to learn.</p>}
      <div className="small muted" role="status">
        {s.publicNotice && !busy && (!masters || (s.publicReady && !near)) ? (
          <p className="row">{s.publicNotice} <button className="quiet" onClick={retry}>Try again</button></p>
        ) : busy && (s.publicReady || !s.mastersLocked) && !level && !top ? <p>Looking up what people play…</p>
          : gone ? <p>Too rare for either database. Go by Stockfish and what you understand.</p>
          : !s.publicReady && <p>To see how often people {top ? 'near your rating ' : ''}play and win with each move, connect Lichess in Settings, under Public games. It's free.</p>}
      </div>
      {(level || top) && (
        <More label="What this means">
          <p><b>Good pick</b>: Stockfish finds it about as good as its best move, at least 1 in 10 play it, and it doesn't score clearly below average here.</p>
          <p><b>Risky, but works</b>: it costs something by Stockfish, but people who play it clearly do better than average, as with many gambits. Learn it well if you choose it.</p>
          <p>The top figure is how many play the move. The bar shows wins, draws and losses for your side, left to right.</p>
          {level && <p><b>Your level</b>: {level.games.toLocaleString()} Lichess games by players rated {s.publicBand} there. Lichess ratings usually run about 200 above Chess.com's.</p>}
          {top && <p><b>Masters</b>: {top.games.toLocaleString()} over-the-board games. Strong players draw more, so they win less often with every move.</p>}
          <p>Results are for everyone who played the move, and stronger players may favor some of them. Small differences mean little.</p>
        </More>
      )}
    </div>
  )
}
