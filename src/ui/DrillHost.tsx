import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { fullLength, MAX_MOVES, MIN_MOVES } from '../core/lines'
import { nameOpening, turnOf } from '../core/position'
import type { Color, MoveSource } from '../core/types'
import { store } from '../services/store'
import { useLayer } from './back'
import { Builder, type Plan } from './Builder'
import { Icon } from './Icon'

interface Host {
  /** Where the sign above the board goes. */
  slot: HTMLElement | null
  /** Opens the line builder. The drill waits out of sight. */
  save: (plan: Plan) => void
  saving: boolean
}
const HostContext = createContext<Host>({ slot: null, save: () => {}, saving: false })
export const useHost = () => useContext(HostContext)

/** Goes around a drill, so it can say whose move it is showing and save a line from any point. */
export function DrillHost({ bar, children }: { bar: (slot: ReactNode) => ReactNode; children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [plan, setPlan] = useState<Plan | null>(null)
  const layer = useLayer(() => setPlan(null))
  const host = useMemo<Host>(() => ({
    slot, saving: !!plan,
    save: (next) => {
      layer.enter()
      setPlan(next)
      scrollTo({ top: 0 })
    },
    // enter always acts on the current history step, whichever render it came from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [slot, plan])
  return (
    <HostContext.Provider value={host}>
      {plan ? (
        <>
          <div className="bar-row"><button className="crumb" onClick={layer.leave}><Icon name="back" /> Back to drill</button></div>
          <Builder plan={plan} done={layer.leave} />
        </>
      ) : bar(<div className="origin-slot" ref={setSlot} />)}
      {children}
    </HostContext.Provider>
  )
}

/** Where a move comes from: you set it, people play it, or Stockfish picked it. */
export type From = 'line' | 'games' | 'engine'
export interface Sign {
  from: From
  title: string
  detail?: string
}

/** Says, in a color you can't miss, whether the drill is following moves you set. */
export function Origin({ sign }: { sign: Sign }) {
  const { slot } = useHost()
  return slot && createPortal(
    <p className={`origin ${sign.from}`} aria-live="polite"><strong>{sign.title}</strong>{sign.detail && <span>{sign.detail}</span>}</p>,
    slot,
  )
}

/** The sign for the answer to a position. */
export function answerSign(color: Color, key: string, uci: string, san: string, source?: MoveSource): Sign {
  if (store.chosen(color, key).includes(uci)) return { from: 'line', title: 'Set by you', detail: `You set ${san}` }
  if (source === 'played') return { from: 'games', title: 'Not set by you', detail: `${san} is from your games` }
  if (source === 'popular') return { from: 'games', title: 'Not set by you', detail: `${san} is what masters play` }
  return { from: 'engine', title: 'Not set by you', detail: `${san} is Stockfish's pick` }
}

/** The first move from a point on that you haven't set, for either side. -1 if there is none. */
export const firstUnset = (color: Color, keys: string[], ucis: string[], from: number) =>
  ucis.findIndex((uci, i) => i >= from && !store.chosen(color, keys[i]).includes(uci))

/**
 * What to open the builder with from a point in a drill. Part way, you carry on from
 * there; one that is over, and long enough, is offered whole from where it left your moves.
 */
export function planFrom(color: Color, keys: string[], ucis: string[], sans: string[], from: number, over = false): Plan | null {
  const ply = sans.length
  const end = fullLength(color, MAX_MOVES)
  if (!ply) return null
  if (ply < end && !(over && ply >= fullLength(color, MIN_MOVES))) return { color, opening: nameOpening(keys).opening, lead: sans, whole: true }
  const start = firstUnset(color, keys, ucis.slice(0, end), from)
  if (start < 0) return null
  return { color, opening: nameOpening(keys.slice(0, end + 1)).opening, lead: sans.slice(0, start), sans: sans.slice(0, end), atEnd: true, whole: true }
}

/** Your own moves from a point on, and how many of them you set. */
export function countSet(color: Color, keys: string[], ucis: string[], from: number): { set: number; all: number } {
  const mine = ucis.map((uci, i) => [keys[i], uci]).filter(([key], i) => i >= from && turnOf(key) === color)
  return { all: mine.length, set: mine.filter(([key, uci]) => store.chosen(color, key).includes(uci)).length }
}
