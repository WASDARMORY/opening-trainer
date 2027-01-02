import { useEffect, useRef, useState } from 'react'
import { isGood } from '../core/analyze'
import { inScope, todaysItems } from '../core/model'
import { numbered, play, START, turnOf } from '../core/position'
import { purpose } from '../core/purpose'
import type { Recap as Round } from '../core/recap'
import { useStore } from '../services/store'
import { useLayer } from './back'
import { Board } from './Board'
import { answerSign, DrillHost, Origin, planFrom, useHost, type Sign } from './DrillHost'
import { day } from './Games'
import { Icon } from './Icon'
import { NothingYet } from './NothingYet'
import { Empty, focus, More, OpeningName, plural } from './parts'
import { LineMoves, ownLine, useFlip, useWalk, useWhy, WalkBar } from './Walk'

/** Time the opponent takes, so you can see your own move land first. */
const THINK = 450
const PAGE = 30

/** Every game of yours with an opening mistake, to play through again until you get it right. */
export function Recap({ importGames, list, review }: { importGames: () => void; list: () => void; review: () => void }) {
  const s = useStore()
  const { left, games, done } = s.recap()
  const [queue, setQueue] = useState<Round[] | null>(null)
  const [round, setRound] = useState(0)
  const [score, setScore] = useState({ right: 0, wrong: 0 })
  const [shown, setShown] = useState(PAGE)
  const layer = useLayer(() => setQueue(null))

  const { drill } = s.settings
  const toReview = s.reviewItems()
  const due = todaysItems(toReview.filter((i) => inScope(i, drill)), drill.newPerDay, Date.now()).length
  if (!toReview.length) return <NothingYet importGames={importGames} />

  const start = (from: Round[]) => {
    layer.enter()
    setScore({ right: 0, wrong: 0 })
    setRound((n) => n + 1)
    setQueue(from)
    scrollTo({ top: 0 })
  }

  if (queue) {
    const [current, ...rest] = queue
    const next = (right: boolean) => {
      setScore((x) => (right ? { ...x, right: x.right + 1 } : { ...x, wrong: x.wrong + 1 }))
      // One you missed goes to the back.
      setQueue(right ? rest : [...rest, current])
      setRound((n) => n + 1)
      scrollTo({ top: 0 })
    }
    const crumb = <button className="crumb" onClick={layer.leave}><Icon name="back" /> Recap</button>
    if (!current)
      return (
        <>
          <div className="bar-row">{crumb}</div>
          <Empty title="All caught up" done>
            <p>{score.wrong ? `You missed ${score.wrong === 1 ? 'one' : score.wrong} along the way, and got every one right in the end.` : 'You got every one right first time.'}</p>
            <p>New games with a mistake show up here.</p>
            <div className="row"><button className="primary" onClick={layer.leave}>Done</button></div>
          </Empty>
        </>
      )
    return (
      <DrillHost bar={(slot) => <div className="bar-row">{crumb}{slot}</div>}>
        <Replay key={round} round={current} left={queue.length} done={score.right} next={next} />
      </DrillHost>
    )
  }

  return (
    <>
      <section className="panel setup">
        <div>
          <h2>{left.length ? `${plural(left.length, 'game')} to play through` : 'All caught up'}</h2>
          <p className="muted small">
            {left.length ? 'Play each one again up to where you went wrong. Get it right once and it leaves the list. Miss it and it comes round again.' : 'New games with a mistake show up here.'}
          </p>
        </div>
        {left.length > 0 && <button className="primary" onClick={() => start(left)}>Start</button>}
      </section>
      {done > 0 && (
        <div className="recap-done">
          <progress className="steps" value={done} max={done + games} aria-label={`${done} of ${plural(done + games, 'game')} done`} />
          <p className="muted small">{plural(done, 'game')} done</p>
        </div>
      )}
      {left.length > 0 && (
        <ol className="list recap">
          {left.slice(0, shown).map((r, i) => {
            const [g] = r.games
            return (
              <li key={g.id}>
                <button onClick={() => start([r, ...left.slice(0, i), ...left.slice(i + 1)])}>
                  <strong className="opening">{g.opening}</strong>
                  <span className="muted small opening">{g.endTime > 0 && `${day(g.endTime)} · `}{g.color === 'w' ? 'White' : 'Black'} vs {g.opponent}{r.games.length > 1 && ` and ${r.games.length - 1} more like it`}</span>
                  <Icon name="forward" />
                </button>
              </li>
            )
          })}
        </ol>
      )}
      {left.length > shown && <button onClick={() => setShown(shown + 50)}>Show more</button>}
      <div className="row">
        <button onClick={review}>{due ? `Review ${due} due` : 'Review'}</button>
        {s.items().length > 0 && <button onClick={list}>All mistakes</button>}
      </div>
    </>
  )
}

interface Wrong {
  /** The move you tried, if you didn't ask for the answer. */
  uci?: string
  loss: number
  punish: string[]
}

/** One game from its first move. Your opponent plays what they played. Give it a new key to start afresh. */
function Replay({ round, left, done, next }: { round: Round; left: number; done: number; next: (right: boolean) => void }) {
  const s = useStore()
  const host = useHost()
  const [game] = round.games
  const { color } = game
  /** How far the game has been played. */
  const [ply, setPly] = useState(0)
  const [note, setNote] = useState('')
  const [checking, setChecking] = useState(false)
  const [wrong, setWrong] = useState<Wrong | null>(null)
  /** The right move you found where the game went wrong. */
  const [found, setFound] = useState<string | null>(null)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => { open.current = false }
  }, [])

  const key = game.keys[ply]
  const yours = turnOf(key) === color
  const last = ply === round.ply
  const over = !!wrong || !!found
  const entry = s.entry(color, key)
  const chosen = s.chosen(color, key)
  // What you set is the answer. Otherwise it's what you played, until the move that went wrong.
  const answer = (chosen.length ? (chosen.find((u) => u === game.ucis[ply] && !last) ?? chosen[0]) : last ? entry?.uci : game.ucis[ply]) ?? game.ucis[ply]
  const san = play(key, answer)?.san ?? ''
  const { lineMoves } = s.settings.drill
  /** The right way on from here: the rest of the game while it was fine, then the move to learn. */
  const correct = () => {
    const rest = (at: number) => {
      const e = s.entry(color, game.keys[at])
      return e ? ownLine(e, at, lineMoves) : []
    }
    if (entry?.uci === answer && (last || chosen.length)) return rest(ply)
    if (answer === game.ucis[ply] && !last) return [...game.sans.slice(ply, round.ply), ...rest(round.ply)]
    return [san]
  }
  const mistakes = s.model(color).corrections.get(key)?.mistakes ?? []
  const { why } = useWhy(wrong?.uci ? { color, key, ply, bad: wrong.uci, good: answer, punish: wrong.punish } : null)
  const line = found ? (found === entry?.uci ? ownLine(entry, ply, lineMoves) : [found]) : wrong ? correct() : []
  const walk = useWalk(`${ply}|${wrong ? 'wrong' : found}`, START, [...game.sans.slice(0, ply), ...line], ply, found ? ply + 1 : ply)
  const flip = useFlip()
  const home = walk.at === ply

  // The opponent's turn.
  useEffect(() => {
    if (yours || over || host.saving) return
    const timer = setTimeout(() => setPly((n) => n + 1), THINK)
    return () => clearTimeout(timer)
  }, [yours, over, ply, host.saving])

  const finish = (uci: string) => {
    setFound(uci)
    if (entry) void s.gradeEntry(entry.id, true)
    void s.finishRecap(round.games)
  }
  const fail = (miss: Wrong) => {
    setNote('')
    setWrong(miss)
    if (entry) void s.gradeEntry(entry.id, false)
  }

  const move = async (uci: string) => {
    const tried = play(key, uci)?.san
    if (!tried) return
    const right = () => {
      if (last) return finish(uci)
      if (entry?.uci === uci) void s.gradeEntry(entry.id, true)
      setNote(uci === game.ucis[ply] ? '' : `${tried} is right too. In this game you played ${game.sans[ply]}.`)
      setPly(ply + 1)
    }
    const fine = () => (chosen.length ? setNote(`${tried} is fine too, but not the move you set. Try again.`) : right())
    if (s.chose(color, key, uci)) return right()
    if (!last && uci === game.ucis[ply]) return fine()
    if (entry && isGood(entry, uci)) return fine()
    const known = mistakes.find((m) => m.mistake.uci === uci)?.mistake
    if (known) return fail({ uci, loss: known.loss, punish: known.punish })
    setChecking(true)
    const j = await s.judge(key, uci).catch(() => null)
    if (!open.current) return
    setChecking(false)
    if (!j) return setNote("Couldn't check that move. Try another, or see the answer.")
    if (j.loss < s.settings.threshold) return fine()
    fail({ uci, loss: j.loss, punish: [] })
  }

  const sign: Sign = wrong ? answerSign(color, key, answer, san, entry?.uci === answer ? entry.source : 'played')
    : found ? (chosen.includes(found) || found === entry?.uci ? answerSign(color, key, found, play(key, found)?.san ?? '', entry?.source)
      : { from: 'games', title: 'Not set by you', detail: `${play(key, found)?.san} is a good move` })
    : !yours ? { from: 'games', title: 'Your game', detail: `vs ${game.opponent}` }
    : chosen.length ? { from: 'line', title: 'You set a move here' } : { from: 'games', title: 'No move set here', detail: 'Any good move is right' }
  const plan = over && !chosen.length ? planFrom(color, walk.keys.slice(0, ply + 1), walk.ucis.slice(0, ply), game.sans.slice(0, ply), ply) : null
  const does = found && purpose(key, found)
  const total = done + left
  const others = round.games.length - 1

  if (host.saving) return null
  return (
    <div className="split">
      <Origin sign={sign} />
      <div className="stage">
        <progress className="steps" value={done + (found ? 1 : 0)} max={total} aria-label={`${done} of ${total} done`} />
        <Board flipped={flip.flipped} position={walk.keys[walk.at]} color={color} last={walk.ucis[walk.at - 1]}
          arrows={wrong && home ? [...(wrong.uci ? [{ uci: wrong.uci, tone: 'bad' } as const] : []), { uci: answer, tone: 'good' }] : []}
          evalAt={s.settings.drill.evalBar ? walk.keys[walk.at] : null}
          onMove={yours && !over && !checking && home ? (u) => void move(u) : undefined} />
        <WalkBar walk={walk} flip={flip} play={wrong ? 'Show the line' : found && line.length > 1 ? "What's next" : undefined}>
          {over || !home ? '' : checking ? 'Checking…' : yours ? 'Your move' : 'Opponent to move…'}
        </WalkBar>
      </div>
      <section className="panel drill">
        {!over && (
          <>
            <OpeningName name={game.opening} />
            <p className="muted small">{note || `${game.endTime > 0 ? `${day(game.endTime)} vs ` : 'vs '}${game.opponent}${others ? `, and ${others} more like it` : ''}`}</p>
            <div className="row snug">
              <button disabled={checking || !yours} onClick={() => fail({ loss: 0, punish: [] })}>Show answer</button>
              {/* Stays at the mistake too, so that it doesn't give away where that is. */}
              <button disabled={checking} onClick={() => { setNote(last ? 'This is where it went wrong.' : ''); setPly(round.ply) }}>Skip to my mistake</button>
            </div>
          </>
        )}
        {wrong && (
          <>
            <div className="row snug">
              <button className="primary" ref={focus} onClick={() => next(false)}>Next</button>
              {plan && <button onClick={() => host.save(plan)}>Save from here</button>}
            </div>
            <p className="verdict bad"><strong>{wrong.uci ? play(key, wrong.uci)?.san : 'The answer'}</strong> <span>{wrong.uci ? `−${Math.round(wrong.loss)}% win chance. ` : ''}The right move is {san}.</span></p>
            <p className="reason">{wrong.uci && !why ? <span className="muted">Working out why…</span> : (wrong.uci && why?.facts[0]) || purpose(key, answer)}</p>
            <LineMoves walk={walk} />
            <p className="muted small">This one comes round again.</p>
          </>
        )}
        {found && (
          <>
            <div className="row snug">
              <button className="primary" ref={focus} onClick={() => next(true)}>{left === 1 ? 'Finish' : 'Next'}</button>
              {plan && <button onClick={() => host.save(plan)}>Save from here</button>}
            </div>
            <p className="verdict good"><strong>Correct</strong> <span>{does || play(key, found)?.san}</span></p>
            <p className="muted small">{others ? `All ${others + 1} games like this are` : 'This game is'} off your list.</p>
            {(walk.playing || walk.at > ply + 1) && <LineMoves walk={walk} />}
          </>
        )}
        <More>
          {over && last && <p>You played {game.sans[ply]} in this game (−{Math.round(game.analysis!.mistake!.loss)}%).</p>}
          {wrong?.uci && why?.facts.slice(1).map((f) => <p key={f}>{f}</p>)}
          <p>{ply ? numbered(game.sans.slice(0, ply), 0) : 'Starting position'}</p>
          {round.games.slice(0, 5).map((g) => (
            <p key={g.id}>{g.endTime > 0 && `${day(g.endTime)} `}vs {g.url ? <a href={g.url} target="_blank" rel="noreferrer">{g.opponent}</a> : g.opponent}</p>
          ))}
        </More>
      </section>
    </div>
  )
}
