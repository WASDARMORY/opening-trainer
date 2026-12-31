/**
 * Keeps an installed app current. The service worker serves a saved copy, and a phone
 * resumes the app instead of reloading it, so new versions have to be looked for.
 */
let registration: ServiceWorkerRegistration | undefined
let ready = false
const listeners = new Set<() => void>()

export const updates = {
  subscribe: (f: () => void) => {
    listeners.add(f)
    return () => listeners.delete(f)
  },
  /** True once a newer version is saved and only a reload away. */
  ready: () => ready,
}

export function watchForUpdates() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  // On the very first visit the worker takes over a page that is already current.
  let current = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (current) {
      ready = true
      listeners.forEach((f) => f())
    }
    current = true
  })
  void navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then((r) => {
      registration = r
      return r.update()
    })
    .catch(() => {})
  const back = () => document.visibilityState === 'visible' && void checkForUpdate()
  document.addEventListener('visibilitychange', back)
  addEventListener('pageshow', back)
  addEventListener('online', back)
}

/** Looks for a newer version. Says whether one is on its way, or null if it couldn't look. */
export async function checkForUpdate(): Promise<boolean | null> {
  try {
    const r = await registration?.update()
    return r === undefined && !registration ? null : ready || !!(registration!.installing || registration!.waiting)
  } catch {
    return null
  }
}
