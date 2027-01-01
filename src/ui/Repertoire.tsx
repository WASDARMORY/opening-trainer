import { useEffect, useRef, useState } from 'react'
import { pickedFor, replyOdds } from '../core/model'
import { nameOpening, play, START, turnOf } from '../core/position'
import type { Color } from '../core/types'
import { store, useStore } from '../services/store'
import type { Spot } from './App'
import { useLayer } from './back'
import { Board } from './Board'
import { Icon, IconButton } from './Icon'
import { Lines } from './Lines'
import { listPicked, OpeningPicker } from './Openings'
import { Choice, focus, OddsTable, OpeningName, pct, plural, Switch } from './parts'
import { Sheet } from './Sheet'
import { useFlip, useWalk, WalkBar } from './Walk'

const fenKey = (sans: string[]) => sans.reduce((key, san) => play(key, san)?.key ?? key, START)

export function Repertoire({ start }: { start: Spot }) {
  const [building, setBuilding] = useState(false)
  const layer = useLayer(() => setBuilding(false))
  const build = () => {
    layer.enter()
    setBuilding(true)
    scrollTo({ top: 0 })
  }
  return building ? <Lines back={layer.leave} /> : <Explore start={start} build={build} />
}

function Explore({ start, build }: { start: Spot; build: () => void }) {
  const s = useStore()
  const { autoReply, evalBar, lineMoves } = s.settings.drill
  const [color, setColor] = useState<Color>(start.color)
  const [sans, setSans] = useState(start.sans)
  /** Set after your own move, so stepping back to a position never triggers a reply. */
  const [awaiting, setAwaiting] = useState(start.color === 'b' && !start.sans.length)
  const [warning, setWarning] = useState('')
  /** What you just did, shown under the board until you move on. */
  const [said, setSaid] = useState({ key: '', text: '' })
  const [, redraw] = useState(0)
  /**
   * The position you asked to see your moves in. They stay hidden until then, so you can
   * test yourself. Coming here to change a move shows them.
   */
  const [peek, setPeek] = useState(start.sans.length ? fenKey(start.sans) : '')

  const walk = useWalk('path', START, sans, 0, start.sans.length)
  const flip = useFlip(color)
  const { at, keys, ucis } = walk
  const key = keys[at]
  const yours = turnOf(key) === color
  /** A line ends with your last move, once it is as long as you practice. */
  const over = !yours && Math.ceil(at / 2) >= lineMoves
  const node = s.model(color).nodes.get(key)
  const entry = s.entry(color, key)
  const mistakes = s.model(color).corrections.get(key)?.mistakes ?? []
  const open = yours && peek === key
  /** Moves your lines set here. They change with the lines, not on this screen. */
  const set = s.setMoves(color, key)

  // Look up public games as you browse opponent positions.
  const wantPublic = !yours && s.settings.drill.publicGames
  useEffect(() => {
    if (wantPublic) void store.getPublic(key, 'near', { soon: true }).then(() => redraw((n) => n + 1)).catch(() => {})
  }, [key, wantPublic])

  const add = (uci: string, mine: boolean) => {
    const m = play(key, uci)
    if (!m) return
    // Following the moves already there keeps the rest of them for the forward button.
    if (sans[at] !== m.san) setSans([...sans.slice(0, at), m.san])
    walk.go(at + 1, true)
    setPeek('')
    setWarning('')
    setAwaiting(mine && Math.ceil((at + 1) / 2) < lineMoves)
  }

  /**
   * Stepping through the line calls off a reply on its way, which would replace the moves
   * ahead. Coming forward to your latest move asks for it again.
   */
  const step = (to: number) => {
    setAwaiting(to > 0 && to === walk.sans.length)
    walk.go(to)
  }

  // The opponent answers by itself.
  useEffect(() => {
    if (!awaiting || !autoReply || yours || over) return
    let current = true
    void Promise.all([
      store.reply(color, keys.slice(0, at + 1)).catch(() => null),
      new Promise((r) => setTimeout(r, 450)),
    ]).then(([next]) => {
      if (!current) return
      setAwaiting(false)
      if (!next) return
      store.replied(color, key, next.uci)
      add(next.uci, false)
    })
    return () => {
      current = false
    }
    // Only a new position or setting should start this again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaiting, autoReply, yours, over, key, color])

  const restart = (c: Color) => {
    setColor(c)
    was.current = pickedFor(s.settings.drill, c).join()
    setSans([])
    walk.go(0)
    setPeek('')
    setWarning('')
    setAwaiting(c === 'b')
    scrollTo({ top: 0 })
  }
  // Picking other openings starts over, so the opponent can head for them.
  const [picking, setPicking] = useState(false)
  const picked = pickedFor(s.settings.drill, color)
  const was = useRef(picked.join())
  useEffect(() => {
    if (was.current === picked.join()) return
    was.current = picked.join()
    restart(color)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked.join()])
  const choose = async (at: string, uci: string) => {
    setWarning('')
    setSaid({ key, text: `Drills now use ${play(at, uci)?.san}` })
    await s.setMove(color, at, uci)
    const j = await s.judge(at, uci).catch(() => null)
    if (j && j.loss >= s.settings.threshold) setWarning(`Saved, but it costs about ${Math.round(j.loss)}% win chance.`)
  }

  const unpick = (at: string, san: string) => {
    setWarning('')
    setSaid({ key, text: `${san} removed` })
    void s.removeMove(color, at)
  }
  /** Marks the move drills use here. Your own choice is a button that takes it back. */
  const tag = entry && !set.length && (entry.source === 'manual' ? (
    <button className="quiet chosen" aria-label={`Chosen: ${entry.san}. Remove`} onClick={() => unpick(key, entry.san)}>
      Chosen <Icon name="close" />
    </button>
  ) : (
    <span className="suggested">
      <span className="tag known">Suggested</span>
      {s.canRemove(entry) && <IconButton icon="close" label={`Remove ${entry.san}`} onClick={() => unpick(key, entry.san)} />}
    </span>
  ))

  const inLine = <span className="tag known">Your line</span>

  const moves = [...(node?.moves.values() ?? [])].sort((a, b) => b.games - a.games)
  // On your turn these are the replies your opponent had a move ago.
  const asked = yours ? at - 1 : at
  const odds = asked < 0 ? [] : replyOdds(s.model(color), keys[asked], s.publicLookup, s.settings.drill)
  // After your move, offer to keep it if it isn't your recorded one.
  const mine = [at - 1, at - 2].find((i) => i >= 0 && turnOf(keys[i]) === color)
  const record = mine === undefined ? undefined : s.entry(color, keys[mine])
  const slip = mine === undefined ? undefined : s.model(color).corrections.get(keys[mine])?.mistakes.find((m) => m.mistake.uci === ucis[mine])
  const played = mine === undefined ? '' : sans[mine]
  /** Whether a move of yours is the one on record, or in one of your lines. */
  const right = (i: number) => s.entry(color, keys[i])?.uci === ucis[i] || s.setMoves(color, keys[i]).some((m) => m.uci === ucis[i])
  const hit = mine !== undefined && right(mine)

  // With nothing known to come, the line is as good as over, though you can still pick a reply.
  const stuck = !yours && !over && !odds.length && !awaiting
  const answers = ucis.slice(0, at).flatMap((_, i) => (turnOf(keys[i]) === color && s.entry(color, keys[i]) ? [right(i)] : []))
  /** Moves to play here that your games don't have. */
  const extra = [...new Map([...(entry ? [entry] : []), ...set].map((m) => [m.uci, m.san]))].filter(([uci]) => !node?.moves.has(uci))

  const buildButton = <button onClick={build}>{s.lines.length ? 'My lines' : 'Build my lines'}</button>

  return (
    <>
      <div className="bar-row">
        <Choice label="Color" value={color} options={[['w', 'White'], ['b', 'Black']]} set={restart} />
        <Switch label="Auto-reply" on={autoReply} set={(on) => void s.saveDrill({ autoReply: on })} />
        {s.games.size > 0 && <IconButton icon="options" label="Openings to play" className={s.settings.drill.openings.length ? 'filtered' : ''} onClick={() => setPicking(true)} />}
      </div>
      <div className="split">
        <div className="stage">
          <Board flipped={flip.flipped} position={key} color={color} last={ucis[at - 1]} onMove={over ? undefined : (u) => add(u, yours)}
            evalAt={evalBar ? key : null} arrows={entry && open ? [{ uci: entry.uci, tone: 'good' }] : []} />
          <WalkBar flip={flip} walk={{ ...walk, go: step }}>{said.key === key ? said.text : yours ? 'Your move' : over ? '' : awaiting && autoReply ? 'Opponent to move…' : 'Pick a reply'}</WalkBar>
        </div>
        <section className="panel">
          {(over || stuck) && (
            <>
              <p className="verdict good">
                <strong>Line finished</strong>
                {answers.length > 0 && <span>{answers.filter(Boolean).length} of {plural(answers.length, 'go-to move')}</span>}
              </p>
              <div className="row"><button className="primary" ref={focus} onClick={() => restart(color)}>Next line</button></div>
            </>
          )}
          <div>
            <OpeningName name={at ? nameOpening(keys.slice(0, at + 1)).opening : 'Starting position'} />
            <p className="muted small">
              {at
                ? `In ${pct(Math.min(1, s.reach(color).get(key) ?? 0))} of your ${color === 'w' ? 'White' : 'Black'} games`
                : picked.length ? `Playing ${listPicked(picked)}`
                : 'Choose your go-to moves. They become the answers in your drills.'}
            </p>
          </div>
          {warning && <p className="notice">{warning}</p>}
          {record && (
            <p className={`verdict small ${hit ? 'good' : slip ? 'bad' : 'plain-told'}`}>
              {hit ? (record.uci === ucis[mine!] ? `${played} is your go-to move` : `${played} is in your lines`)
                : slip ? `${played} costs about ${Math.round(slip.mistake.loss)}% win chance. Your go-to move is ${record.san}`
                : `You played ${played}. Your go-to move is ${record.san}`}
            </p>
          )}
          {yours && !open && (moves.length > 0 || entry) && (
            <div className="row">
              <button onClick={() => setPeek(key)}>Show my moves</button>
              {!at && buildButton}
            </div>
          )}
          {!at && (open || !yours || (!moves.length && !entry)) && <div className="row">{buildButton}</div>}
          {(open || (yours && !moves.length && !entry)) && (
            <ul className="plain choices">
              {extra.map(([uci, san]) => (
                <li key={uci} className="on"><button className="link" onClick={() => add(uci, true)}>{san}</button>{set.length ? inLine : tag}</li>
              ))}
              {moves.map((m) => {
                const bad = mistakes.find((x) => x.mistake.uci === m.uci)
                return (
                  <li key={m.uci} className={entry?.uci === m.uci ? 'on' : ''}>
                    <button className="link" onClick={() => add(m.uci, true)}>{m.san}</button>
                    <span className="muted small">{plural(m.games, 'game')}</span>
                    {bad && <span className="tag missed">−{Math.round(bad.mistake.loss)}%</span>}
                    {set.length ? set.some((x) => x.uci === m.uci) && inLine : entry?.uci === m.uci
                      ? tag
                      : <button className="quiet" aria-label={`Choose ${m.san}`} onClick={() => void choose(key, m.uci)}>Choose</button>}
                  </li>
                )
              })}
              {!moves.length && !entry && <li className="muted">New to you. Play any move.</li>}
            </ul>
          )}
          {open || over ? null : odds.length ? (
            <div>
              {yours && <p className="muted small">{at > 1 ? `Replies to ${sans[at - 2]}` : "Opponent's first moves"}</p>}
              <OddsTable odds={odds} played={yours ? ucis[at - 1] : undefined} onPick={yours ? undefined : (u) => add(u, false)} />
            </div>
          ) : !yours && <p className="muted">No games go further.</p>}
          {mine !== undefined && record?.uci !== ucis[mine] && !s.setMoves(color, keys[mine]).length && !s.isHabit(color, keys[mine], ucis[mine]) && (
            <button onClick={() => void choose(keys[mine], ucis[mine])}>Choose {walk.sans[mine]} as my go-to move</button>
          )}
          {mine !== undefined && !yours && record?.uci === ucis[mine] && s.canRemove(record) && (
            <button onClick={() => unpick(keys[mine], record.san)}>Remove {record.san} as my go-to move</button>
          )}
        </section>
      </div>
      {picking && <Sheet title="Openings to play" close={() => setPicking(false)}><OpeningPicker /></Sheet>}
    </>
  )
}
