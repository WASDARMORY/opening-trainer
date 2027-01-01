import { useEffect, useRef, useState } from 'react'
import { TOLERANCE, whiteScore, winPct } from '../core/analyze'
import { candidates, crowd, ENOUGH, pickOf, type Record } from '../core/popular'
import type { Odds } from '../core/model'
import { numbered, play, toSan } from '../core/position'
import type { Color, EngineLine, Live, PublicMove } from '../core/types'
import { bandOf, STRONG } from '../services/explorer'
import { store, useStore } from '../services/store'
import { More, pct, plural } from './parts'

/** Wait this long before asking Lichess, so stepping through moves doesn't look up every one. */
const SETTLE = 300

interface Found {
  strong?: PublicMove[]
  masters?: PublicMove[]
  busy: boolean
  retry: () => void
}

/** What strong amateurs, and masters, do in a position. */
function usePublic(key: string, on: boolean): Found {
  const s = useStore()
  const [asked, setAsked] = useState({ key: '', done: false })
  const [tries, setTries] = useState(0)
  const strong = s.strongLookup(key)
  const masters = s.mastersLookup(key)
  const { lichessToken } = s.settings
  useEffect(() => {
    if (!on) return
    let current = true
    setAsked({ key, done: false })
    const timer = setTimeout(() => {
      const look = { results: true, soon: true }
      void Promise.all([store.getPublic(key, 'strong', look), store.getPublic(key, 'masters', look)])
        .catch(() => {})
        .then(() => current && setAsked({ key, done: true }))
    }, SETTLE)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [key, on, lichessToken, tries])
  const retry = () => {
    store.retryPublic()
    setTries((n) => n + 1)
  }
  return { strong, masters, busy: asked.key !== key || !asked.done, retry }
}

interface Rating {
  /** Win chance it costs, next to the best move. */
  loss: number
  line: EngineLine
}

/** What Stockfish makes of each move. The ones it isn't showing are checked one at a time. */
function useRatings(key: string, ucis: string[], live: Live | null, on: boolean): Map<string, Rating> {
  const [, redraw] = useState(0)
  const checked = useRef(new Map<string, Rating>())
  const ratings = new Map<string, Rating>()
  const lines = live?.key === key ? live.lines : []
  if (on)
    for (const uci of ucis) {
      const line = lines.find((l) => l.uci === uci)
      const deeper = line ? null : store.liveJudgement(key, uci)
      const rating = line ? { loss: Math.max(0, winPct(lines[0]) - winPct(line)), line }
        : deeper ? { loss: deeper.loss, line: deeper.played } : checked.current.get(`${key}|${uci}`)
      if (rating) ratings.set(uci, rating)
    }
  // Wait for the live lines first, as they cover the best moves.
  const missing = on && lines.length ? ucis.filter((u) => !ratings.has(u)).join() : ''
  useEffect(() => {
    if (!missing) return
    let current = true
    void (async () => {
      for (const uci of missing.split(',')) {
        const j = await store.judge(key, uci).catch(() => null)
        if (j) checked.current.set(`${key}|${uci}`, { loss: j.loss, line: j.played })
        if (!current) return
        if (j) redraw((n) => n + 1)
      }
    })()
    return () => {
      current = false
    }
  }, [key, missing])
  return ratings
}

function Rated({ position, rating, best }: { position: string; rating?: Rating; best: boolean }) {
  if (!rating) return <td className="cost muted">…</td>
  const { loss, line } = rating
  const [tone, text] = best ? ['win', 'Best'] : loss < TOLERANCE ? ['win', 'Good']
    : [loss >= store.settings.threshold ? 'bad' : 'muted', `−${Math.round(loss)}%`]
  return <td className="cost">{whiteScore(position, line).text}<small className={tone}>{text}</small></td>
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
            <small>won {pct(results.won)}</small>
            <span className="wdl"><i style={{ width: `${results.won * 100}%` }} /><i style={{ width: `${results.drew * 100}%` }} /><i style={{ width: `${results.lost * 100}%` }} /></span>
          </>
        ) : r.games < ENOUGH && <small>few games</small>}
      </span>
    </td>
  )
}

/** Rows that fit on a phone under the board. The rest are a tap away. */
const SHORT = 5

/**
 * The moves to choose from, in one table. For you: how sound each one is, and how it works
 * out for people. For the opponent: how sound it is, and how likely you are to face it.
 */
export function MoveChoices({ position, ply, color, yours, odds, live, check, onPick }: {
  position: string
  ply: number
  color: Color
  /** Whether it is your turn, and not the opponent's. */
  yours: boolean
  /** How likely each of the opponent's replies is. */
  odds: Odds[]
  live: Live | null
  /** Whether Stockfish may rate the moves. */
  check: boolean
  onPick: (uci: string) => void
}) {
  const s = useStore()
  const found = usePublic(position, yours)
  const { busy, retry } = found
  const [strong, masters] = yours ? [found.strong, found.masters] : []
  const [longFor, setLongFor] = useState('')
  const best = check && live?.key === position ? live.lines : []
  const every = candidates({
    set: s.setMoves(color, position),
    own: [...(s.model(color).nodes.get(position)?.moves.values() ?? [])],
    engine: best.flatMap((l) => {
      const m = play(position, l.uci)
      return m ? [{ uci: l.uci, san: m.san }] : []
    }),
    near: yours ? strong : odds.map((o) => ({ uci: o.uci, san: o.san, games: o.chance })),
    masters,
  }, longFor === position ? 12 : SHORT + 1)
  const more = longFor !== position && every.length > SHORT
  // Leave out the least played, but never one you set or Stockfish's first choice.
  const extra = more ? every.findLast((r) => !r.set && r.uci !== best[0]?.uci) : undefined
  const rows = every.filter((r) => r !== extra)
  const ratings = useRatings(position, rows.map((r) => r.uci), live, check)
  const level = strong?.length ? crowd(strong, color) : undefined
  const top = masters?.length ? crowd(masters, color) : undefined
  const chance = new Map(odds.map((o) => [o.uci, o.chance]))
  const pv = best[0] ? toSan(position, best[0].pv) : []

  const gone = !busy && !level && !top && s.publicReady && !s.publicNotice
  return (
    <div className="popular">
      {rows.length ? (
        <table aria-label={yours ? 'Your options' : "Opponent's replies"}>
          <thead>
            <tr>
              <th>{yours ? 'Move' : 'Reply'}</th>
              {check && <th>Stockfish</th>}
              {!yours && odds.length > 0 && <th>Chance</th>}
              {level && <th>Strong</th>}
              {top && <th>Masters</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const pick = yours ? pickOf(r.uci, ratings.get(r.uci)?.loss, level, top) : null
              return (
                <tr key={r.uci} className={r.uci === best[0]?.uci ? 'best' : ''}>
                  <td className="move">
                    <button className="link" onClick={() => onPick(r.uci)}>{r.san}</button>
                    <small>
                      {r.set && <span className="set">{yours ? 'Your line' : 'In your lines'}</span>}
                      {pick === 'good' && <span className="win">Good pick</span>}
                      {pick === 'risky' && <span className="risky">Risky but works</span>}
                      {r.own > 0 && !pick && <span className="muted">{plural(r.own, 'game')}</span>}
                    </small>
                  </td>
                  {check && <Rated position={position} rating={ratings.get(r.uci)} best={r.uci === best[0]?.uci} />}
                  {!yours && odds.length > 0 && (
                    <td className="crowd">{pct(chance.get(r.uci) ?? 0)}<span className="wdl"><i style={{ width: `${(chance.get(r.uci) ?? 0) * 100}%` }} /></span></td>
                  )}
                  {level && <Group record={level.moves.get(r.uci)} who="Strong players" />}
                  {top && <Group record={top.moves.get(r.uci)} who="Masters" />}
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : <p className="muted">{check ? 'Thinking…' : yours ? 'Play the move you want to learn.' : 'Play any reply for your opponent.'}</p>}
      {more && <button className="quiet" onClick={() => setLongFor(position)}>More moves</button>}
      {pv.length > 0 && <p className="small muted best-line">Depth {live!.depth}{live!.done ? '' : '…'} · Best line: {numbered(pv, ply)}</p>}
      {yours && <div className="small muted" role="status">
        {s.publicNotice && !busy && (!masters || (s.publicReady && !strong)) ? (
          <p className="row">{s.publicNotice} <button className="quiet" onClick={retry}>Try again</button></p>
        ) : busy && (s.publicReady || !s.mastersLocked) && !level && !top ? <p>Looking up what people play…</p>
          : gone ? <p>Too rare for either database. Go by Stockfish and what you understand.</p>
          : !s.publicReady && <p>To see how often {top ? 'strong amateurs' : 'people'} play and win with each move, connect Lichess in Settings, under Public games. It's free.</p>}
      </div>}
      {(level || top) && (
        <More label="What this means">
          <p><b>Good pick</b>: Stockfish finds it about as good as its best move, at least 1 in 10 play it, and it doesn't score clearly below average here.</p>
          <p><b>Risky but works</b>: it costs something by Stockfish, but people who play it clearly do better than average, as with many gambits. Learn it well if you choose it.</p>
          <p>Under <b>Stockfish</b>, the top figure is the position after the move, in pawns. Plus is better for White.</p>
          <p>Under the others, it is how many play the move. The bar shows wins, draws and losses for your side, left to right.</p>
          {level && <p><b>Strong</b>: {level.games.toLocaleString()} Lichess games by players rated {bandOf(STRONG.ratings)} there, or very roughly 1800–2300 on Chess.com. They know their openings, and still play like people.</p>}
          {top && <p><b>Masters</b>: {top.games.toLocaleString()} over-the-board games. Strong players draw more, so they win less often with every move.</p>}
          <p>Results are for everyone who played the move, and stronger players may favor some of them. Small differences mean little.</p>
        </More>
      )}
    </div>
  )
}
