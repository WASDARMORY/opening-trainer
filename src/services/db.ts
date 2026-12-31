import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { EngineLine, Entry, Game, PublicMove } from '../core/types'

interface Schema extends DBSchema {
  games: { key: string; value: Game }
  entries: { key: string; value: Entry }
  evals: { key: string; value: EngineLine[] }
  public: { key: string; value: PublicMove[] }
  meta: { key: string; value: unknown }
}

let opened: Promise<IDBPDatabase<Schema>> | null = null

export function db() {
  opened ??= openDB<Schema>('opening-trainer', 1, {
    upgrade(d) {
      d.createObjectStore('games', { keyPath: 'id' })
      d.createObjectStore('entries', { keyPath: 'id' })
      d.createObjectStore('evals')
      d.createObjectStore('public')
      d.createObjectStore('meta')
    },
    // Phones may drop the connection while the app is in the background. Open a new one then.
    terminated: () => (opened = null),
  })
  opened.catch(() => (opened = null))
  return opened
}
