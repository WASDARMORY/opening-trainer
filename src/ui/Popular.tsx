import { useEffect, useRef, useState } from 'react'
import { TOLERANCE, whiteScore, winPct } from '../core/analyze'
import { candidates, crowd, ENOUGH, pickOf, short, type Record } from '../core/popular'
import { likelyReplies } from '../core/model'
import { numbered, play, toSan } from '../core/position'
import type { Color, EngineLine, Live, PublicMove } from '../core/types'
import { bandOf, STRONG } from '../services/explorer'
import { store, useStore } from '../services/store'
import { More, pct, plural } from './parts'

/** Wait this long before asking Lichess, so stepping through moves doesn't look up every one. */
const SETTLE = 300
/** How often to ask again by itself about a position, when Lichess can't be reached. */
const RETRIES = 5

interface Found {
  strong?: PublicMove[]
  masters?: PublicMove[]
  busy: boolean
  failed: boolean
  retry: () => void
}

/** What strong amateurs, and masters, do in a position. For the opponent's turn, also what players near your rating do. */
function usePublic(key: string, theirs: boolean): Found {
  const s = useStore()
  const [asked, setAsked] = useState({ key: '', done: false })
  const [tries, setTries] = useState(0)
  const [, redraw] = useState(0)
  const strong = s.strongLookup(key)
  const masters = s.mastersLookup(key)
  const { lichessToken } = s.settings
  useEffect(() => {
    let current = true
    setAsked({ key, done: false })
    const timer = setTimeout(() => {
      const look = { results: true, soon: true, wanted: () => current }
      // The last one asked for is looked up first. Each is shown as it comes in.
      const groups = ['strong', 'masters', ...(theirs ? ['near' as const] : [])] as const
      void Promise.all(groups.map((who) => store.getPublic(key, who, { ...look, results: who !== 'near' }).then(() => current && redraw((n) => n + 1))))
        .catch(() => {})
        .then(() => current && setAsked({ key, done: true }))
    }, SETTLE)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [key, theirs, lichessToken, tries])
  const busy = asked.key !== key || !asked.done
  // A lookup that failed is made again once Lichess may be asked.
  const again = useRef({ key, times: 0 })
  const failed = !busy && !!s.publicNotice && (!masters || (s.publicReady && (!strong || (theirs && !s.publicLookup(key)))))
  useEffect(() => {
    if (!failed) return
    if (again.current.key !== key) again.current = { key, times: 0 }
    if (again.current.times++ >= RETRIES) return
    const timer = setTimeout(() => setTries((n) => n + 1), store.publicWait + 200)
    return () => clearTimeout(timer)
  }, [failed, key])
  const retry = () => {
    store.retryPublic()
    setTries((n) => n + 1)
  }
  return { strong, masters, busy, failed, retry }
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

/** A column's name over the number of games behind it, so you know how much its figures say. */
function Counted({ name, games }: { name: string; games: number }) {
  return (
    <th className={games < ENOUGH ? 'thin' : ''}>
      {name}
      <small aria-label={plural(games, 'game')}>{short(games)}<span className="unit">{games === 1 ? ' game' : ' games'}</span></small>
    </th>
  )
}

function Group({ record: r, who, bare, thin }: { record?: Record; who: string; /** Only how many play it. */ bare?: boolean; /** Too few games in all to go by. */ thin?: boolean }) {
  const look = `crowd ${thin ? 'thin' : ''}`
  if (!r) return <td className="crowd muted">–</td>
  const results = bare ? undefined : r.results
  const label = `${who}: ${pct(r.share)} play it, ${plural(r.games, 'game')}` +
    (results ? `. Won ${pct(results.won)}, drew ${pct(results.drew)}, lost ${pct(results.lost)}` : '')
  return (
    <td className={look} title={label}>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">
        {pct(r.share)}
        {results ? (
          <>
            <small>won {pct(results.won)}{r.games < ENOUGH && ` of ${r.games}`}</small>
            <span className="wdl"><i style={{ width: `${results.won * 100}%` }} /><i style={{ width: `${results.drew * 100}%` }} /><i style={{ width: `${results.lost * 100}%` }} /></span>
          </>
        ) : !bare && r.games < ENOUGH && <small>{plural(r.games, 'game')}</small>}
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
export function MoveChoices({ position, ply, color, yours, live, check, onPick }: {
  position: string
  ply: number
  color: Color
  /** Whether it is your turn, and not the opponent's. */
  yours: boolean
  live: Live | null
  /** Whether Stockfish may rate the moves. */
  check: boolean
  onPick: (uci: string) => void
}) {
  const s = useStore()
  const { strong, masters, busy, failed, retry } = usePublic(position, !yours)
  /** How likely each of the opponent's replies is. Left out until Lichess has answered. */
  const odds = yours || (s.publicReady && !s.publicLookup(position)) ? [] : likelyReplies(s.model(color), position, s.publicLookup, s.settings.drill)
  const [longFor, setLongFor] = useState('')
  const best = check && live?.key === position ? live.lines : []
  const every = candidates({
    set: s.setMoves(color, position),
    own: yours ? [...(s.model(color).nodes.get(position)?.moves.values() ?? [])] : [],
    engine: best.flatMap((l) => {
      const m = play(position, l.uci)
      return m ? [{ uci: l.uci, san: m.san }] : []
    }),
    near: yours || !odds.length ? strong : odds.map((o) => ({ uci: o.uci, san: o.san, games: o.chance })),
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
  /** The games behind the chances. */
  const faced = odds.reduce((n, o) => n + o.ownGames, 0) +
    (odds.some((o) => o.publicShare !== null) ? (s.publicLookup(position) ?? []).reduce((n, m) => n + m.games, 0) : 0)
  const pv = best[0] ? toSan(position, best[0].pv) : []

  /** Too few master games to tell you anything. */
  const rare = !busy && !failed && !!masters && (top?.games ?? 0) < ENOUGH
  const gone = !busy && !level && !top && s.publicReady && !s.publicNotice
  return (
    <div className={`popular ${yours ? '' : 'theirs'}`}>
      {rows.length ? (
        <table aria-label={yours ? 'Your options' : "Opponent's replies"}>
          <thead>
            <tr>
              <th>{yours ? 'Move' : 'Reply'}</th>
              {check && <th>Stockfish</th>}
              {!yours && odds.length > 0 && <Counted name="Chance" games={faced} />}
              {level && <Counted name="Strong" games={level.games} />}
              {top && <Counted name="Masters" games={top.games} />}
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
                    <td className={`crowd ${faced < ENOUGH ? 'thin' : ''}`}>{pct(chance.get(r.uci) ?? 0)}<span className="wdl"><i style={{ width: `${(chance.get(r.uci) ?? 0) * 100}%` }} /></span></td>
                  )}
                  {level && <Group record={level.moves.get(r.uci)} who="Strong players" bare={!yours} thin={level.games < ENOUGH} />}
                  {top && <Group record={top.moves.get(r.uci)} who="Masters" bare={!yours} thin={top.games < ENOUGH} />}
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : <p className="muted">{check ? 'Thinking…' : yours ? 'Play the move you want to learn.' : 'Play any reply for your opponent.'}</p>}
      {more && <button className="quiet" onClick={() => setLongFor(position)}>More moves</button>}
      {pv.length > 0 && <p className="small muted best-line">Depth {live!.depth}{live!.done ? '' : '…'} · Best line: {numbered(pv, ply)}</p>}
      <div className="small muted" role="status">
        {failed ? (
          <p className="row">{s.publicNotice} {!s.publicSlow && <button className="quiet" onClick={retry}>Try again</button>}</p>
        ) : busy && (s.publicReady || !s.mastersLocked) && !level && !top ? <p>Looking up what people play…</p>
          : gone ? <p>Too rare for either database. Go by Stockfish and what you understand.</p>
          : !s.publicReady && !busy && (rare ? (
            <p>{top ? `Only ${plural(top.games, 'master game')} got here` : 'Masters hardly ever get here'}. Strong amateurs do far more often. To see what they play, connect Lichess in Settings, under Public games. It's free.</p>
          ) : yours && <p>To see how often strong amateurs play and win with each move, connect Lichess in Settings, under Public games. It's free.</p>)}
        {s.publicReady && rare && level && <p>{top ? `Only ${plural(top.games, 'master game')} got here` : 'Masters hardly ever get here'}, so go by Strong.</p>}
      </div>
      {(level || top) && (
        <More label="What this means">
          {yours && <><p><b>Good pick</b>: Stockfish finds it about as good as its best move, at least 1 in 10 play it, and it doesn't score clearly below average here.</p>
          <p><b>Risky but works</b>: it costs something by Stockfish, but people who play it clearly do better than average, as with many gambits. Learn it well if you choose it.</p></>}
          {!yours && odds.length > 0 && <p><b>Chance</b>: how likely you are to face each reply. {odds[0].publicShare === null ? `It comes from your own games, as there are none from Lichess${s.publicReady ? ' here' : ' without a token'}.` : `It comes from Lichess players rated ${s.publicBand}, which is near your rating, and not from your own games.`}</p>}
          <p>Under <b>Stockfish</b>, the top figure is the position after the move, in pawns. Plus is better for White.</p>
          <p>The count under a heading is how many games reached this position. Columns with fewer than {ENOUGH} are faded, as their figures could be down to luck.</p>
          <p>Under the others, it is how many play the move.{yours && ' The bar shows wins, draws and losses for your side, left to right. Moves with fewer than 30 games say how many, as in won 40% of 10.'}</p>
          {level && <p><b>Strong</b>: {level.games.toLocaleString()} Lichess games by players rated {bandOf(STRONG.ratings)} there, or very roughly 1800–2300 on Chess.com. They know their openings, and still play like people.</p>}
          {top && <p><b>Masters</b>: {top.games.toLocaleString()} over-the-board games. {yours && 'Strong players draw more, so they win less often with every move.'}</p>}
          {yours && <p>Results are for everyone who played the move, and stronger players may favor some of them. Small differences mean little.</p>}
        </More>
      )}
    </div>
  )
}
