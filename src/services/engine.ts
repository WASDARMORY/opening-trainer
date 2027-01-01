import { fenOf } from '../core/position'
import type { EngineLine, Search, SearchOptions } from '../core/types'

/** Anything that speaks UCI one line at a time: a browser worker, or Node in tests. */
export interface Transport {
  send(line: string): void
  listen(handler: (line: string) => void): void
  close(): void
}

export function parseInfo(text: string): (EngineLine & { index: number; depth: number }) | null {
  if (!text.startsWith('info ') || /\b(lower|upper)bound\b/.test(text)) return null
  const score = / score (cp|mate) (-?\d+)/.exec(text)
  const pv = / pv (.+)$/.exec(text)
  if (!score || !pv) return null
  const moves = pv[1].trim().split(/\s+/)
  return {
    depth: Number(/ depth (\d+)/.exec(text)?.[1] ?? 0),
    index: Number(/ multipv (\d+)/.exec(text)?.[1] ?? 1),
    uci: moves[0],
    pv: moves,
    ...(score[1] === 'cp' ? { cp: Number(score[2]) } : { mate: Number(score[2]) }),
  }
}

/** Longest a search may take, in ms. A few wild positions would otherwise take minutes. */
const CAP = 15_000
const URGENT_CAP = 5000
/** One you are watching goes on for as long as you stay, within reason for a phone's battery. */
const LIVE_CAP = 5 * 60_000

/** How long past its cap an engine may stay silent before it counts as dead. */
const GRACE = 4000
/** The first search also has to download and start Stockfish. */
const LOADING = 30_000

/** Called each time a search has looked one move deeper. */
export type Watch = (lines: EngineLine[], depth: number) => void

class Engine {
  private watch: { at: number; tell: Watch } | null = null
  private lines = new Map<number, EngineLine>()
  private done: ((lines: EngineLine[] | null) => void) | null = null
  private loaded = false
  private timer: ReturnType<typeof setTimeout> | undefined
  /** How long the search may go on once the engine shows signs of life. */
  private allowed = 0

  constructor(private transport: Transport) {
    transport.listen((text) => {
      this.loaded = true
      if (text.startsWith('bestmove')) {
        const lines = this.sorted()
        const done = this.done
        this.done = null
        done?.(lines)
        return
      }
      if (this.allowed && text.startsWith('info ')) {
        this.expect(this.allowed)
        this.allowed = 0
      }
      const info = parseInfo(text)
      if (!info) return
      const { index, depth, ...line } = info
      this.lines.set(index, line)
      // Stockfish reports its lines in order, so the last one completes the set.
      if (this.done && index === this.watch?.at) this.watch.tell(this.sorted(), depth)
    })
    transport.send('uci')
    transport.send('setoption name Hash value 32')
  }

  private sorted() {
    return [...this.lines.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])
  }

  /** Gives up on the engine unless it answers in time. */
  private expect(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      const done = this.done
      this.done = null
      done?.(null)
    }, ms)
  }

  /** Gives null if the engine never answers. Phones can kill it while the app is in the background. */
  search(key: string, o: SearchOptions, cap: number, watch?: Watch): Promise<EngineLine[] | null> {
    return new Promise((resolve) => {
      // A dead engine shows within the usual time, however long the search may go on.
      this.allowed = cap > CAP ? cap + GRACE : 0
      this.expect(Math.min(cap, CAP) + (this.loaded ? GRACE : LOADING))
      this.lines = new Map()
      this.watch = watch ? { at: o.multipv ?? 1, tell: watch } : null
      this.done = (lines) => {
        clearTimeout(this.timer)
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
    if (!this.done) return
    this.allowed = 0
    this.expect(this.loaded ? GRACE : LOADING)
  }

  close() {
    clearTimeout(this.timer)
    this.transport.close()
  }
}

interface Job {
  key: string
  options: SearchOptions
  resolve: (lines: EngineLine[]) => void
  urgent: boolean
  /** Set for a search someone is watching. */
  watch?: Watch
  cancelled?: boolean
  interrupted: boolean
  tries: number
}

const rank = (j: Job) => (j.urgent ? 2 : j.watch ? 1 : 0)

/**
 * Shares searches between several engines. Urgent ones (drills) go first, then the one
 * being watched, then background work. When every engine is busy, a search pushes a less
 * important one aside instead of waiting for it.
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

  /**
   * A search that reports as it goes. Ask for no more lines than there are legal moves.
   * Gives null if it was stopped early or the engine failed.
   */
  live(key: string, options: SearchOptions, watch: Watch): { result: Promise<EngineLine[] | null>; stop: () => void } {
    let job!: Job
    const result = new Promise<EngineLine[] | null>((resolve) => {
      job = {
        key, options, urgent: false, interrupted: false, tries: 0,
        watch: (lines, depth) => void (job.cancelled || watch(lines, depth)),
        resolve: (lines) => resolve(job.cancelled || !lines.length ? null : lines),
      }
      this.add(job)
      this.next()
    })
    const stop = () => {
      if (job.cancelled) return
      job.cancelled = true
      const waiting = this.queue.indexOf(job)
      if (waiting >= 0) {
        this.queue.splice(waiting, 1)
        return job.resolve([])
      }
      for (const [engine, j] of this.busy) {
        if (j !== job || j.interrupted) continue
        j.interrupted = true
        engine.stop()
      }
    }
    return { result, stop }
  }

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

  /** Jobs wait in order, behind more important ones. */
  private add(job: Job, front = false) {
    const at = this.queue.findIndex((j) => (front ? rank(j) <= rank(job) : rank(j) < rank(job)))
    this.queue.splice(at < 0 ? this.queue.length : at, 0, job)
  }

  private next() {
    while (this.idle.length && this.queue.length) void this.run(this.idle.pop()!, this.queue.shift()!)
    // Engines already told to stop will take the first jobs in the queue.
    const giving = [...this.busy.values()].filter((j) => j.interrupted).length
    for (const job of this.queue.slice(giving)) {
      const [least] = [...this.busy].filter(([, j]) => !j.interrupted).sort((a, b) => rank(a[1]) - rank(b[1]))
      if (!least || rank(least[1]) >= rank(job)) break
      least[1].interrupted = true
      least[0].stop()
    }
  }

  private async run(engine: Engine, job: Job) {
    this.busy.set(engine, job)
    const lines = await engine.search(job.key, job.options, job.urgent ? URGENT_CAP : job.watch ? LIVE_CAP : CAP, job.watch)
    this.busy.delete(engine)
    if (lines) this.idle.push(engine)
    else {
      engine.close()
      this.idle.push(new Engine(this.create()))
    }
    const again = !job.cancelled && (job.interrupted || (!lines && job.tries++ < 1))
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
