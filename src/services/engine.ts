import { fenOf } from '../core/position'
import type { EngineLine, Search, SearchOptions } from '../core/types'

/** Anything that speaks UCI one line at a time: a browser worker, or Node in tests. */
export interface Transport {
  send(line: string): void
  listen(handler: (line: string) => void): void
  close(): void
}

export function parseInfo(text: string): (EngineLine & { index: number }) | null {
  if (!text.startsWith('info ') || /\b(lower|upper)bound\b/.test(text)) return null
  const score = / score (cp|mate) (-?\d+)/.exec(text)
  const pv = / pv (.+)$/.exec(text)
  if (!score || !pv) return null
  const moves = pv[1].trim().split(/\s+/)
  return {
    index: Number(/ multipv (\d+)/.exec(text)?.[1] ?? 1),
    uci: moves[0],
    pv: moves,
    ...(score[1] === 'cp' ? { cp: Number(score[2]) } : { mate: Number(score[2]) }),
  }
}

/** Longest a search may take, in ms. A few wild positions would otherwise take minutes. */
const CAP = 15_000
const URGENT_CAP = 5000

/** How long past its cap an engine may stay silent before it counts as dead. */
const GRACE = 4000
/** The first search also has to download and start Stockfish. */
const LOADING = 30_000

class Engine {
  private lines = new Map<number, EngineLine>()
  private done: ((lines: EngineLine[]) => void) | null = null
  private loaded = false

  constructor(private transport: Transport) {
    transport.listen((text) => {
      this.loaded = true
      if (text.startsWith('bestmove')) {
        const lines = [...this.lines.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])
        const done = this.done
        this.done = null
        done?.(lines)
        return
      }
      const info = parseInfo(text)
      if (!info) return
      const { index, ...line } = info
      this.lines.set(index, line)
    })
    transport.send('uci')
    transport.send('setoption name Hash value 32')
  }

  /** Gives null if the engine never answers. Phones can kill it while the app is in the background. */
  search(key: string, o: SearchOptions, cap: number): Promise<EngineLine[] | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.done = null
        resolve(null)
      }, cap + (this.loaded ? GRACE : LOADING))
      this.lines = new Map()
      this.done = (lines) => {
        clearTimeout(timer)
        resolve(lines)
      }
      this.transport.send(`setoption name MultiPV value ${o.multipv ?? 1}`)
      this.transport.send(`position fen ${fenOf(key)}`)
      this.transport.send(`go depth ${o.depth} movetime ${cap}${o.only ? ` searchmoves ${o.only}` : ''}`)
    })
  }

  /** Cuts the current search short. */
  stop() {
    this.transport.send('stop')
  }

  close() {
    this.transport.close()
  }
}

interface Job {
  key: string
  options: SearchOptions
  resolve: (lines: EngineLine[]) => void
  urgent: boolean
  interrupted: boolean
  tries: number
}

/**
 * Shares searches between several engines. Urgent ones (drills) go first, and push
 * background work aside when every engine is busy, so a drill never waits for it.
 */
export class EnginePool {
  private idle: Engine[]
  private busy = new Map<Engine, Job>()
  private queue: Job[] = []

  constructor(private create: () => Transport, readonly size: number) {
    this.idle = Array.from({ length: size }, () => new Engine(create()))
  }

  search: Search = (key, options) =>
    new Promise((resolve) => {
      this.add({ key, options, resolve, urgent: !!options.urgent, interrupted: false, tries: 0 })
      this.next()
    })

  /** Moves a search that was asked for in the background to the front. */
  hurry(key: string, o: SearchOptions) {
    const same = (j: Job) =>
      j.key === key && j.options.depth === o.depth && (j.options.multipv ?? 1) === (o.multipv ?? 1) && j.options.only === o.only
    for (const job of this.busy.values()) if (same(job)) job.urgent = true
    const job = this.queue.find((j) => !j.urgent && same(j))
    if (!job) return
    this.queue.splice(this.queue.indexOf(job), 1)
    job.urgent = true
    this.add(job)
    this.next()
  }

  /** Urgent jobs wait in order, ahead of all others. */
  private add(job: Job, front = false) {
    const urgent = this.queue.filter((j) => j.urgent).length
    if (job.urgent) this.queue.splice(front ? 0 : urgent, 0, job)
    else if (front) this.queue.splice(urgent, 0, job)
    else this.queue.push(job)
  }

  private next() {
    while (this.idle.length && this.queue.length) void this.run(this.idle.pop()!, this.queue.shift()!)
    const waiting = this.queue.filter((j) => j.urgent).length
    const giving = [...this.busy.values()].filter((j) => j.interrupted).length
    const background = [...this.busy].filter(([, j]) => !j.urgent && !j.interrupted)
    for (const [engine, job] of background.slice(0, Math.max(0, waiting - giving))) {
      job.interrupted = true
      engine.stop()
    }
  }

  private async run(engine: Engine, job: Job) {
    this.busy.set(engine, job)
    const lines = await engine.search(job.key, job.options, job.urgent ? URGENT_CAP : CAP)
    this.busy.delete(engine)
    if (lines) this.idle.push(engine)
    else {
      engine.close()
      this.idle.push(new Engine(this.create()))
    }
    const again = job.interrupted || (!lines && job.tries++ < 1)
    job.interrupted = false
    if (again) this.add(job, true)
    else job.resolve(lines ?? [])
    this.next()
  }

  close() {
    for (const e of [...this.idle, ...this.busy.keys()]) e.close()
  }
}

export function workerTransport(onError: (message: string) => void): Transport {
  const worker = new Worker(new URL('engine/stockfish-19-lite-single.js', document.baseURI))
  worker.onerror = (e) => onError(e.message || 'Stockfish could not start')
  return {
    send: (line) => worker.postMessage(line),
    listen: (handler) => {
      worker.onmessage = (e) => String(e.data).split('\n').forEach(handler)
    },
    close: () => worker.terminate(),
  }
}
