import { useEffect, useRef } from 'react'

/** What the browser remembers about each step: the screen, what is open on top of it, and the scroll position. */
interface Step {
  view?: unknown
  layer?: number
  y?: number
  /** How a list was set up, for coming back to it. */
  kept?: unknown
}

const now = () => (history.state ?? {}) as Step

/** Adds a step, noting how far down the current one was scrolled. */
export function step(next: Step) {
  history.replaceState({ ...now(), y: scrollY }, '')
  history.pushState(next, '')
}

/** Saves how this screen is set up, to call just before leaving it. Coming back finds it in kept. */
export const keep = (setup: unknown) => history.replaceState({ ...now(), kept: setup }, '')
export const kept = <T>() => now().kept as T | undefined

/** Closes everything opened on top of the current screen. False if nothing was. */
export function closeAll(): boolean {
  const open = now().layer ?? 0
  if (open) history.go(-open)
  return open > 0
}

/** Goes back to an earlier scroll position once the screen there has been drawn. */
export const restoreScroll = (e: PopStateEvent) =>
  requestAnimationFrame(() => requestAnimationFrame(() => scrollTo({ top: (e.state as Step | null)?.y ?? 0 })))

/**
 * Something opened on top of a screen that the back gesture should close. Call enter
 * when it opens; leave closes it the same way a swipe back would.
 */
export function useLayer(close: () => void) {
  // Coming back to a step with something open on it, the next step back closes it.
  const depth = useRef(now().layer ?? 0)
  const leaving = useRef(false)
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    const pop = (e: PopStateEvent) => {
      if (!depth.current || ((e.state as Step | null)?.layer ?? 0) >= depth.current) return
      depth.current = 0
      leaving.current = false
      latest.current()
    }
    addEventListener('popstate', pop)
    return () => removeEventListener('popstate', pop)
  }, [])
  return {
    enter: () => {
      depth.current = (now().layer ?? 0) + 1
      step({ view: now().view, layer: depth.current })
    },
    leave: () => {
      // A second tap before the first has taken effect must not go back twice.
      if (leaving.current) return
      // Nothing to go back to when another step has been added on top since.
      if ((now().layer ?? 0) < depth.current) depth.current = 0
      if (!depth.current) return latest.current()
      leaving.current = true
      history.back()
    },
  }
}
