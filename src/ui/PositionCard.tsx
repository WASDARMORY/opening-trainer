import { useMemo, useState, type ReactNode } from 'react'
import { isGood } from '../core/analyze'
import type { Item } from '../core/model'
import { numbered, play, START, toSan } from '../core/position'
import { purpose } from '../core/purpose'
import type { Game } from '../core/types'
import { useStore } from '../services/store'
import type { Spot } from './App'
import { Board, type Arrow } from './Board'
import { answerSign, Origin, planFrom, useHost, type Sign } from './DrillHost'
import { focus, More, OpeningName, pct, plural, points, SOURCE, StatusTag } from './parts'
import { LineMoves, MoreWhy, ownLine, useFlip, useWalk, useWhy, WalkBar, Why } from './Walk'

type Phase = 'ask' | 'checking' | 'wrong' | 'done'

interface Props {
  item: Item
  /** The game to take the lead-up from. */
  game?: Game
  /** A few words on where you are in the session. */
  top: ReactNode
  /** Progress through the session, for the bar above the board. */
  steps?: { done: number; total: number; label: string }
  /** Called once the position is finished, with whether you got it first time. */
  onDone?: (first: boolean) => void
  onNext: () => void
  nextLabel?: string
  playOn: (spot: Spot) => void
  /** Out of sight while you play on, but kept as it is. */
  away: boolean
}

/** One position to solve. Give it a new key to start it afresh. */
export function PositionCard({ item, game, top, steps, onDone, onNext, nextLabel = 'Next', playOn, away }: Props) {
  const s = useStore()
  const host = useHost()
  const [phase, setPhase] = useState<Phase>('ask')
  const [missed, setMissed] = useState(false)
  /** You asked for the answer, so the move shown is one from your games. */
  const [shown, setShown] = useState(false)
  const [note, setNote] = useState('')
  const [wrong, setWrong] = useState<{ uci: string; loss: number; punish: string[] } | null>(null)

  const { correction } = item
  /** Another right move, played in place of the usual answer: one you chose, or one as good when you chose none. */
  const [other, setOther] = useState<{ uci: string; san: string } | null>(null)
  const entry = other ? { ...item.entry, ...other, line: [other.san] } : item.entry
  const { key, color } = entry
  const { ply } = correction
  const example = game ?? correction.mistakes[0]?.games[0]
  const { lineMoves } = s.settings.drill
  const lead = item.saved?.lead ?? example.sans.slice(0, ply)

  const { why, moves } = useWhy(
    wrong && { color, key, ply, bad: wrong.uci, good: entry.uci, punish: wrong.punish },
  )
  // The board can be stepped back through the game, and on through the line being shown.
  const line = phase === 'done' ? ownLine(entry, ply, lineMoves) : phase === 'wrong' ? moves : []
  const walk = useWalk(phase === 'done' ? 'done' : (wrong?.uci ?? 'ask'), START, [...lead, ...line], ply, phase === 'done' ? ply + 1 : ply)
  const flip = useFlip()
  const home = walk.at === ply
  const does = useMemo(() => purpose(key, entry.uci), [key, entry.uci])

  const fail = (uci: string, loss: number, punish: string[]) => {
    if (!missed) void s.gradeEntry(entry.id, false)
    setMissed(true)
    setWrong({ uci, loss, punish })
    setNote('')
    setPhase('wrong')
  }

  const move = async (uci: string) => {
    const san = play(key, uci)?.san
    if (!san) return
    const right = () => {
      if (uci !== entry.uci) setOther({ uci, san })
      if (!missed) void s.gradeEntry(entry.id, true)
      setPhase('done')
      onDone?.(!missed)
    }
    if (uci === entry.uci) return right()
    if (phase === 'wrong') return
    // Lines can differ here. Any of the moves you chose is right.
    if (s.chose(color, key, uci)) return right()
    const fine = () => {
      // The app's own pick is only a suggestion. Yours is the one to remember.
      if (!s.chosen(color, key).length) return right()
      setPhase('ask')
      setNote(`${san} is fine too, but not the move you ${item.saved ? 'saved' : 'set'}. Try again.`)
    }
    if (isGood(entry, uci)) return fine()
    const known = correction.mistakes.find((m) => m.mistake.uci === uci)?.mistake
    if (known) return fail(uci, known.loss, known.punish)
    setPhase('checking')
    const j = await s.judge(key, uci).catch(() => null)
    if (!j) {
      setPhase('ask')
      return setNote("Couldn't check that move. Try another, or see the answer.")
    }
    if (j.loss < s.settings.threshold) {
      void s.acceptMove(entry.id, uci)
      return fine()
    }
    fail(uci, j.loss, toSan(key, j.played.pv))
  }

  const show = () => {
    // A move from your lines has no mistake to go with it.
    if (item.saved) {
      if (!missed) void s.gradeEntry(entry.id, false)
      setMissed(true)
      setNote('')
      return setPhase('wrong')
    }
    const { mistake } = correction.mistakes.find((m) => m.games.some((g) => g.id === example.id)) ?? correction.mistakes[0]
    setShown(true)
    fail(mistake.uci, mistake.loss, mistake.punish)
  }

  const arrows: Arrow[] =
    phase === 'wrong' && home ? [...(wrong ? [{ uci: wrong.uci, tone: 'bad' } as const] : []), { uci: entry.uci, tone: 'good' }] : []

  // Until you have answered, this says only whether the answer is yours, not what it is.
  const sign: Sign = phase === 'wrong' || phase === 'done' ? other && !s.chosen(color, key).includes(other.uci) ? { from: 'games', title: 'Not set by you', detail: s.chose(color, key, other.uci) ? `${other.san} opens a line of yours` : `${other.san} is a good move too` }
    : answerSign(color, key, entry.uci, entry.san, entry.source)
    : s.chosen(color, key).includes(entry.uci) ? { from: 'line', title: 'You set a move here' }
    : { from: entry.source === 'engine' ? 'engine' : 'games', title: 'No move set here',
        detail: entry.source === 'engine' ? 'Stockfish picked the answer' : entry.source === 'popular' ? 'Masters picked the answer' : 'Answer is from your games' }
  const plan = phase === 'done' && !s.chosen(color, key).length ? planFrom(color, walk.keys.slice(0, ply + 1), walk.ucis.slice(0, ply), lead, ply) : null

  if (away || host.saving) return null
  return (
    <div className="split">
      <Origin sign={sign} />
      <div className="stage">
        {steps && <progress className="steps" value={steps.done} max={steps.total} aria-label={steps.label} />}
        <Board flipped={flip.flipped} position={walk.keys[walk.at]} color={color} last={walk.ucis[walk.at - 1]} arrows={arrows}
          evalAt={!s.settings.drill.evalBar ? null : arrows.length && wrong ? (play(key, wrong.uci)?.key ?? key) : walk.keys[walk.at]}
          onMove={(phase === 'ask' || phase === 'wrong') && home ? (u) => void move(u) : undefined} />
        <WalkBar walk={walk} flip={flip} play={phase === 'wrong' && wrong ? 'Show why' : phase === 'done' && line.length > 1 ? "What's next" : undefined}>
          {phase === 'ask' && home && (item.saved ? 'Find the move you saved' : 'Find a better move')}
          {phase === 'checking' && 'Checking…'}
          {phase === 'wrong' && home && <span className="todo">Play <strong>{entry.san}</strong></span>}
        </WalkBar>
      </div>
      <section className="panel drill">
        {(phase === 'ask' || phase === 'checking') && (
          <>
            <OpeningName name={correction.opening} />
            {note ? <p>{note}</p> : <p className="muted small">{top}</p>}
            <div className="row"><button disabled={phase === 'checking'} onClick={show}>Show answer</button></div>
          </>
        )}
        {phase === 'wrong' && !wrong && <p>{does || `${entry.san} is the move you saved.`}</p>}
        {phase === 'wrong' && wrong && (
          <>
            <p className="verdict bad"><strong>{shown && 'You played '}{play(key, wrong.uci)?.san}</strong> <span>−{Math.round(wrong.loss)}% win chance</span></p>
            <Why why={why} walk={walk} />
          </>
        )}
        {phase === 'done' && (
          <>
            <div className="row snug">
              <button className="primary" ref={focus} onClick={onNext}>{nextLabel}</button>
              {Math.floor(ply / 2) + 1 < lineMoves && (
                <button onClick={() => playOn({ color, sans: [...lead, entry.san] })}>Play on</button>
              )}
              {plan && <button onClick={() => host.save(plan)}>Save from here</button>}
            </div>
            <p className={`verdict told ${missed ? '' : 'good'}`}><strong>{missed ? "You'll see this again soon" : 'Correct'}</strong> <span>{does || entry.san}</span></p>
            {/* Your next moves stay hidden unless you ask what comes next. */}
            {(walk.playing || walk.at > ply + 1) && <LineMoves walk={walk} />}
          </>
        )}
        <More>
          {phase === 'wrong' && wrong && <MoreWhy why={why} walk={walk} model={item.model} />}
          {(phase === 'wrong' || phase === 'done') && (
            <>
              <p>{item.entry.san}: {SOURCE[item.entry.source]}</p>
              {correction.mistakes.map(({ mistake, games }) => (
                <p key={mistake.uci}>You played {mistake.san} in {plural(games.length, 'game')} ({points(mistake.loss)}).</p>
              ))}
            </>
          )}
          <p>{numbered(lead, 0)}</p>
          <p><StatusTag status={item.status} /> In {pct(item.reach)} of your {color === 'w' ? 'White' : 'Black'} games</p>
        </More>
      </section>
    </div>
  )
}
