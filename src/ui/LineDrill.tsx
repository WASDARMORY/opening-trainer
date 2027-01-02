import { Chess } from 'chess.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { isGood } from '../core/analyze'
import { colorsIn, pickedFor, pickWeighted, type Start } from '../core/model'
import { fenOf, nameOpening, numbered, play, START, toSan, turnOf } from '../core/position'
import type { Color } from '../core/types'
import { store, useStore, type Reply } from '../services/store'
import type { Spot } from './App'
import { Board } from './Board'
import { answerSign, countSet, firstUnset, Origin, planFrom, useHost, type From, type Sign } from './DrillHost'
import { listPicked } from './Openings'
import { focus, More, OddsTable, OpeningName, plural } from './parts'
import { MoreWhy, useFlip, useWalk, useWhy, WalkBar, Why } from './Walk'

interface Line {
  color: Color
  keys: string[]
  sans: string[]
  ucis: string[]
  /** Where each of the opponent's replies came from, by ply. */
  by: Record<number, From>
}

function fresh(color: Color, sans: string[] = []): Line {
  const line: Line = { color, keys: [START], sans: [], ucis: [], by: {} }
  for (const san of sans) {
    const m = play(line.keys.at(-1)!, san)
    if (!m) break
    line.keys.push(m.key)
    line.sans.push(m.san)
    line.ucis.push(m.uci)
  }
  return line
}

/** A move you got wrong, with the moves that led there. */
interface Missed {
  lead: string[]
  played: string
  right: string
}

/** Time the opponent takes, so you can see your own move land first. */
const THINK = 450

/** Openings in an order of their own, so that practicing them all doesn't always start the same. */
const shuffled = (spots: Spot[]) => spots.map((spot) => ({ spot, at: Math.random() })).sort((a, b) => a.at - b.at).map((x) => x.spot)

/** A whole opening against realistic replies, from the start or from given positions in turn. */
export function LineDrill({ from, back, built }: { from: Spot[] | null; back: () => void; /** Practicing lines you built, one after another. */ built?: boolean }) {
  const s = useStore()
  const host = useHost()
  const d = s.settings.drill
  const [spots] = useState(() => from && shuffled(from))
  const [turn, setTurn] = useState(0)
  const spot = spots && spots[turn % spots.length]
  /** The opening this line started from, if it is one from your games. */
  const [opening, setOpening] = useState<Start | null>(null)
  const [line, setLine] = useState<Line>(() => (spot ? fresh(spot.color, spot.sans) : fresh('w')))
  const [over, setOver] = useState('')
  const [note, setNote] = useState('')
  const [checking, setChecking] = useState(false)
  const [wrong, setWrong] = useState<{ uci: string; right: string; loss: number; punish: string[] } | null>(null)
  const [reply, setReply] = useState<Reply | null>(null)
  const [score, setScore] = useState({ right: 0, wrong: 0 })
  const [missed, setMissed] = useState<Missed[]>([])
  const [round, setRound] = useState(0)
  const run = useRef(0)
  /** Fine moves tried here that your lines don't have. */
  const astray = useRef(0)

  const begin = useCallback((next: Line) => {
    run.current++
    setRound((n) => n + 1)
    setLine(next)
    setOver('')
    setNote('')
    setChecking(false)
    setWrong(null)
    setReply(null)
    astray.current = 0
    setScore({ right: 0, wrong: 0 })
  }, [])
  const start = useCallback(() => {
    setMissed([])
    if (spot) return begin(fresh(spot.color, spot.sans))
    // An opening from your games, as often as you come across it
    const colors = colorsIn(store.settings.drill)
    const color = colors[pickWeighted(colors.map(() => 1))]
    const starts = store.starts(color)
    const from = starts.length ? starts[pickWeighted(starts.map((o) => o.weight))] : null
    setOpening(from)
    begin(fresh(color, from?.sans))
  }, [begin, spot])
  /** The same opening once more. */
  const again = () => {
    setMissed([])
    begin(fresh(line.color, spot?.sans ?? opening?.sans))
  }
  /** On to the next opening, when practicing several. */
  const next = () => (spots && spots.length > 1 ? setTurn(turn + 1) : start())
  /** Plays on again from a move you missed. The others stay listed for when this line ends. */
  const retry = (m: Missed) => {
    setMissed((all) => all.filter((x) => x !== m))
    begin(fresh(line.color, m.lead))
    scrollTo({ top: 0 })
  }

  // Start over when the line being practiced no longer matches the options.
  useEffect(start, [start, d.color, d.openings.join()])

  const key = line.keys.at(-1)!
  const yours = turnOf(key) === line.color
  const ply = line.sans.length

  const push = useCallback((uci: string, by?: From) => {
    setLine((l) => {
      const m = play(l.keys.at(-1)!, uci)
      return m ? { ...l, keys: [...l.keys, m.key], sans: [...l.sans, m.san], ucis: [...l.ucis, m.uci], by: by ? { ...l.by, [l.sans.length]: by } : l.by } : l
    })
  }, [])

  useEffect(() => {
    if (new Chess(fenOf(key)).isGameOver()) setOver('Game over')
  }, [key, round])

  // The opponent's turn.
  useEffect(() => {
    if (yours || over) return
    const id = ++run.current
    void (async () => {
      const { drill } = store.settings
      // A line you built ends where you ended it.
      if (built ? !store.setMoves(line.color, key).length : Math.ceil(ply / 2) >= drill.lineMoves) return setOver('Line finished')
      const [next] = await Promise.all([
        store.reply(line.color, line.keys, built).catch(() => null),
        new Promise((r) => setTimeout(r, THINK)),
      ])
      if (run.current !== id) return
      if (!next) return setOver('No games go further')
      store.replied(line.color, key, next.uci)
      setReply(next)
      push(next.uci, next.set ? 'line' : next.odds.length ? 'games' : 'engine')
    })()
  }, [round, yours, over, line.keys, ply, line.color, push, built])

  const { why, moves } = useWhy(
    wrong && { color: line.color, key, ply, bad: wrong.uci, good: wrong.right, punish: wrong.punish },
  )
  const walk = useWalk(`${round}|${ply}|${wrong?.uci}`, START, [...line.sans, ...(wrong ? moves : [])], ply)
  const flip = useFlip(round)
  const live = walk.at === ply

  const move = async (uci: string) => {
    if (wrong) {
      if (uci !== wrong.right) return
      setWrong(null)
      setNote('')
      return push(uci)
    }
    const entry = s.entry(line.color, key)
    const set = s.setMoves(line.color, key)
    const good = (text = '') => {
      // Right only counts on the first try.
      if (!astray.current) {
        if (entry?.uci === uci) void s.gradeEntry(entry.id, true)
        setScore((x) => ({ ...x, right: x.right + 1 }))
      }
      astray.current = 0
      setNote(text)
      push(uci)
    }
    if (s.chose(line.color, key, uci)) return good()
    if (!set.length && (entry ? isGood(entry, uci) : s.isHabit(line.color, key, uci))) return good()

    const id = run.current
    setChecking(true)
    const j = await s.judge(key, uci).catch(() => null)
    if (run.current !== id) return
    setChecking(false)
    if (!j) return setNote("Couldn't check that move. Try another.")
    const san = play(key, uci)!.san
    if (j.loss < s.settings.threshold) {
      if (!set.length) return good('Good move')
      return setNote(astray.current++ ? `Your line has ${set.map((m) => m.san).join(' or ')}` : `${san} is fine, but not in your line. Try again`)
    }
    astray.current = 0
    if (entry) void s.gradeEntry(entry.id, false)
    setScore((x) => ({ ...x, wrong: x.wrong + 1 }))
    const best = set[0]?.uci ?? entry?.uci ?? j.best.uci
    setMissed((all) => [...all, { lead: line.sans, played: san, right: play(key, best)?.san ?? '' }])
    setWrong({ uci, right: best, loss: j.loss, punish: toSan(key, j.played.pv) })
  }

  // Whose moves these are. The moves that only led here don't count.
  const base = (spot ?? opening)?.sans.length ?? 0
  const sign = (): Sign => {
    if (wrong) return answerSign(line.color, key, wrong.right, play(key, wrong.right)?.san ?? '', s.entry(line.color, key)?.uci === wrong.right ? s.entry(line.color, key)?.source : undefined)
    if (over && live) {
      const { set, all } = countSet(line.color, line.keys, line.ucis, base)
      return set === all ? { from: 'line', title: 'Your line', detail: 'You set every move' } : { from: 'engine', title: 'Not all set by you', detail: `You set ${set} of ${plural(all, 'move')}` }
    }
    const at = Math.min(walk.at, ply)
    const last = line.sans[at - 1]
    if (turnOf(line.keys[at]) !== line.color) {
      if (!at) return { from: 'engine', title: 'Opponent starts' }
      const set = s.chosen(line.color, line.keys[at - 1]).includes(line.ucis[at - 1])
      return set ? { from: 'line', title: 'Set by you', detail: `You set ${last}` } : { from: 'engine', title: 'Not set by you', detail: `You haven't set ${last}` }
    }
    const reply = at && (s.chosen(line.color, line.keys[at - 1]).includes(line.ucis[at - 1]) ? 'line' : line.by[at - 1])
    const detail = !reply ? undefined : reply === 'line' ? `${last} is from your line` : reply === 'games' ? `${last} is from games` : `Stockfish played ${last}`
    return s.chosen(line.color, line.keys[at]).length ? { from: 'line', title: 'You set a move here', detail } : { from: 'engine', title: 'No move set here', detail }
  }
  const off = firstUnset(line.color, line.keys, line.ucis, base) >= 0 || (yours && !s.chosen(line.color, key).length)
  const plan = off && !wrong && over !== 'Game over' ? planFrom(line.color, line.keys, line.ucis, line.sans, base, !!over) : null

  const picked = listPicked(pickedFor(d, line.color))
  const side = line.color === 'w' ? 'White' : 'Black'
  const right = wrong && play(key, wrong.right)?.san
  const tally = [`${score.right} right`, score.wrong > 0 && `${score.wrong} wrong`].filter(Boolean).join(', ')

  if (host.saving) return null
  return (
    <div className="split">
      <Origin sign={sign()} />
      <div className="stage">
        <Board flipped={flip.flipped} position={walk.keys[walk.at]} color={line.color} last={walk.ucis[walk.at - 1]}
          arrows={wrong && live ? [{ uci: wrong.uci, tone: 'bad' }, { uci: wrong.right, tone: 'good' }] : []}
          evalAt={!d.evalBar ? null : wrong && live ? (play(key, wrong.uci)?.key ?? key) : walk.keys[walk.at]}
          onMove={yours && !over && !checking && live ? (u) => void move(u) : undefined} />
        <WalkBar walk={walk} flip={flip} play={wrong ? 'Show why' : undefined}>
          {!live ? '' : wrong ? <span className="todo">Play <strong>{right}</strong></span> : over ? '' : checking ? 'Checking…' : !yours ? 'Opponent to move…' : 'Your move'}
        </WalkBar>
      </div>
      <section className="panel drill">
        {over ? (
          <p className="verdict good"><strong>{over}</strong> <span>{tally}</span></p>
        ) : wrong ? (
          <>
            <p className="verdict bad"><strong>{play(key, wrong.uci)?.san}</strong> <span>−{Math.round(wrong.loss)}% win chance</span></p>
            <Why why={why} walk={walk} />
          </>
        ) : (
          <div>
            <OpeningName name={ply ? nameOpening(line.keys).opening : yours ? 'Play your first move' : `You are ${side}`} />
            <p className="muted small">
              {[!ply && picked, opening && ply === base && `From ${plural(opening.games, 'game')} of yours`, note, (score.right > 0 || score.wrong > 0) && tally].filter(Boolean).join(' · ')}
            </p>
          </div>
        )}
        {!wrong && (over || ply > 0) && (
          <div className="row snug">
            {over && from && !built && <button className="primary" ref={focus} onClick={back}>Back to drill</button>}
            <button className={over && (!from || built) ? 'primary' : ''} onClick={over && (!from || built) ? next : again}>{over && (!from || built) ? 'Next line' : 'Restart'}</button>
            {!over && !from && opening && <button onClick={start}>New opening</button>}
            {plan && <button onClick={() => host.save(plan)}>{plan.atEnd ? 'Save this line' : 'Save from here'}</button>}
          </div>
        )}
        {over && missed.length > 0 && (
          <ul className="plain choices">
            {missed.map((m) => (
              <li key={m.lead.join() + m.played}>
                <span className="fix"><s>{numbered([m.played], m.lead.length)}</s> <strong>{m.right}</strong></span>
                <button className="quiet" aria-label={`Try ${numbered([m.played], m.lead.length)} again`} onClick={() => retry(m)}>Try again</button>
              </li>
            ))}
          </ul>
        )}
        {ply > 0 && (
          <More>
            {wrong && <MoreWhy why={why} walk={walk} model={s.model(line.color)} />}
            <p>{numbered(line.sans, 0)}</p>
            {reply && reply.odds.length > 0 && <OddsTable odds={reply.odds} played={reply.uci} />}
          </More>
        )}
      </section>
    </div>
  )
}
