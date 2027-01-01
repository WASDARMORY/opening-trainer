import { expect, it, vi } from 'vitest'
import { EnginePool, type Transport } from '../src/services/engine'

/** A stand-in engine that answers only when told to, or when stopped. */
function fake() {
  const engines: { sent: string[]; answer: () => void; closed: boolean }[] = []
  const create = (): Transport => {
    let hear: (line: string) => void = () => {}
    const e = {
      sent: [] as string[], closed: false,
      answer: () => { hear('info depth 1 score cp 10 pv e2e4'); hear('bestmove e2e4') },
    }
    engines.push(e)
    return {
      send: (l) => { e.sent.push(l); if (l === 'uci') hear('uciok'); if (l === 'stop') e.answer() },
      listen: (f) => { hear = f }, close: () => { e.closed = true },
    }
  }
  return { engines, create }
}
const flush = () => vi.advanceTimersByTimeAsync(0)
const asked = (sent: string[]) => sent.filter((l) => l.startsWith('position')).map((l) => l.split(' ')[2])

it('pushes background work aside for a drill, then finishes it', async () => {
  vi.useFakeTimers()
  const { engines, create } = fake()
  const pool = new EnginePool(create, 1)
  const slow = pool.search('slow w - -', { depth: 18 })
  const quick = pool.search('quick w - -', { depth: 12, urgent: true })
  await flush()
  expect(asked(engines[0].sent)).toEqual(['slow', 'quick'])
  engines[0].answer()
  expect((await quick)[0].uci).toBe('e2e4')
  await flush()
  expect(asked(engines[0].sent)).toEqual(['slow', 'quick', 'slow'])
  engines[0].answer()
  expect(await slow).toHaveLength(1)
  vi.useRealTimers()
})

it('hurries a background search that a drill now needs', async () => {
  const { engines, create } = fake()
  const pool = new EnginePool(create, 1)
  void pool.search('a w - -', { depth: 18 })
  void pool.search('b w - -', { depth: 18 })
  const c = pool.search('c w - -', { depth: 18 })
  pool.hurry('c w - -', { depth: 18, urgent: true })
  await Promise.resolve()
  await new Promise((r) => setTimeout(r))
  expect(asked(engines[0].sent)).toEqual(['a', 'c'])
  engines[0].answer()
  expect(await c).toHaveLength(1)
})

it('replaces an engine that has died, and tries again', async () => {
  vi.useFakeTimers()
  const { engines, create } = fake()
  const pool = new EnginePool(create, 1)
  const result = pool.search('x w - -', { depth: 12, urgent: true })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(engines[0].closed).toBe(true)
  expect(engines).toHaveLength(2)
  engines[1].answer()
  expect(await result).toHaveLength(1)
  vi.useRealTimers()
})

it('runs a watched search ahead of background work, and stops it on request', async () => {
  const { engines, create } = fake()
  const pool = new EnginePool(create, 1)
  void pool.search('a w - -', { depth: 18 })
  void pool.search('b w - -', { depth: 18 })
  const seen: number[] = []
  const live = pool.live('live w - -', { depth: 22 }, (_, depth) => seen.push(depth))
  const flushed = () => new Promise((r) => setTimeout(r))
  await flushed()
  expect(asked(engines[0].sent)).toEqual(['a', 'live'])
  // An urgent search still comes first, and the watched one picks up again after it.
  const quick = pool.search('quick w - -', { depth: 12, urgent: true })
  await flushed()
  engines[0].answer()
  await quick
  await flushed()
  expect(asked(engines[0].sent)).toEqual(['a', 'live', 'quick', 'live'])
  const before = seen.length
  expect(before).toBeGreaterThan(0)
  live.stop()
  expect(await live.result).toBeNull()
  await flushed()
  expect(seen).toHaveLength(before)
  expect(asked(engines[0].sent)).toEqual(['a', 'live', 'quick', 'live', 'a'])
})

it('lets a watched search go on, but soon notices an engine that died', async () => {
  vi.useFakeTimers()
  const engines: { hear: (line: string) => void; closed: boolean; sent: string[] }[] = []
  const pool = new EnginePool(() => {
    const e = { hear: (_: string) => {}, closed: false, sent: [] as string[] }
    engines.push(e)
    return { send: (l) => void e.sent.push(l), listen: (f) => { e.hear = f }, close: () => { e.closed = true } }
  }, 1)
  const live = pool.live('a w - -', { depth: 50 }, () => {})
  engines[0].hear('info depth 20 score cp 10 pv e2e4')
  await vi.advanceTimersByTimeAsync(4 * 60_000)
  expect(engines[0].closed).toBe(false)
  // Told to stop, it says nothing.
  live.stop()
  await vi.advanceTimersByTimeAsync(5000)
  expect([engines[0].closed, await live.result]).toEqual([true, null])
  // The next one never starts looking, so it is replaced within the usual time.
  void pool.live('b w - -', { depth: 50 }, () => {})
  await vi.advanceTimersByTimeAsync(46_000)
  expect(engines[1].closed).toBe(true)
  pool.close()
  vi.useRealTimers()
})
