import { Chess } from 'chess.js'
import { useSyncExternalStore } from 'react'
import { analysisSig, blamesSlip, chooseMove, findMistake, isGood, judge, NoAnswer, shorten, winPct, type Judgement } from '../core/analyze'
import { explain, type Explanation } from '../core/explain'
import {
  buildModel, lineOdds, listItems, openingStarts, pickedFor, pickWeighted, reachChances, replyOdds, towards, yourMoves,
  type Item, type Model, type Odds, type PublicLookup, type Start,
} from '../core/model'
import { findGaps, leftLine, savedItems, type Gap, type Left } from '../core/coverage'
import { covers, lineId, opensLine, setAt, setBy, type SetMove, togglePin } from '../core/lines'
import { gameFromPgn, splitPgn } from '../core/pgn'
import { recapOf } from '../core/recap'
import { entryId, fenOf, play, toSan, turnOf } from '../core/position'
import { grade, newCard, reviewFromGame } from '../core/srs'
import {
  DEFAULT_SETTINGS, upgradeSettings, type Pin,
  type BuiltLine, type Color, type DrillSettings, type Entry, type Game, type Live, type Mistake, type PublicMove, type Search, type Settings,
} from '../core/types'
import { fetchGames } from './chesscom'
import { db } from './db'
import { EnginePool, workerTransport } from './engine'
import { bandOf, bucketsFor, ExplorerError, fetchPublic, STRONG, type Who } from './explorer'

export interface Progress {
  label: string
  done: number
  total: number
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** The longest an opponent's reply waits for Lichess. */
const LOOKUP_WAIT = 2500
/** Pause public lookups this long after Lichess refuses one. */
const PUBLIC_PAUSE = 60_000
/** After a failed connection, which is often over in a moment. */
const PUBLIC_RETRY = 10_000
/** Rest between questions to Lichess, in ms, as it turns away those who ask too fast: for what is on screen, and for the rest. */
const REST_SOON = 250
const REST = 1000
/** Looking ahead is never urgent, so it goes slowest. */
const REST_AHEAD = 4000
/** How much longer to rest once Lichess has complained. */
const EASE = 4

/** Live analysis shows this many moves, and stops at this depth if time doesn't stop it first. */
const LIVE_LINES = 3
const LIVE_DEPTH = 50
/** The first few depths change too quickly to be worth showing. */
const LIVE_FROM = 8

/** Phones get fewer engines, to spare memory and battery. */
function engineCount() {
  const most = matchMedia('(pointer: coarse)').matches ? 2 : 4
  return Math.max(1, Math.min(most, (navigator.hardwareConcurrency || 2) - 1))
}

export interface Reply {
  uci: string
  odds: Odds[]
  /** It comes from a line you built. */
  set?: boolean
}

export interface Backup {
  settings: Settings
  games: Game[]
  entries: Entry[]
  /** Missing from backups made before lines could be built. */
  lines?: BuiltLine[]
}

class Store {
  ready = false
  settings: Settings = DEFAULT_SETTINGS
  games = new Map<string, Game>()
  entries = new Map<string, Entry>()
  lines: BuiltLine[] = []
  progress: Progress | null = null
  error = ''
  publicNotice = ''
  /** Lichess wouldn't show master games without a token. */
  mastersLocked = false
  lastSync = 0

  private months: string[] = []
  private publicCache = new Map<string, PublicMove[]>()
  private publicPausedUntil = 0
  private pool: EnginePool | null = null
  private busy = false
  private stopped = false
  private version = 0
  private dataVersion = 0
  private listeners = new Set<() => void>()
  private memo = new Map<string, { version: number; value: unknown }>()

  subscribe = (f: () => void) => {
    this.listeners.add(f)
    return () => this.listeners.delete(f)
  }
  snapshot = () => this.version

  /** Redraws the screen. Pass false when only progress moved, to keep derived data. */
  private changed(data = true) {
    this.version++
    if (data) this.dataVersion++
    this.listeners.forEach((f) => f())
  }

  /** Caches a derived value until the data changes. */
  private derive<T>(name: string, make: () => T): T {
    const hit = this.memo.get(name)
    if (hit && hit.version === this.dataVersion) return hit.value as T
    const value = make()
    this.memo.set(name, { version: this.dataVersion, value })
    return value
  }

  async load() {
    const d = await db()
    const saved = (await d.get('meta', 'settings')) as Partial<Settings> | undefined
    this.settings = upgradeSettings(saved)
    if (saved && saved.version !== this.settings.version) await d.put('meta', this.settings, 'settings')
    this.months = ((await d.get('meta', 'months')) as string[]) ?? []
    this.lastSync = ((await d.get('meta', 'lastSync')) as number) ?? 0
    this.lines = ((await d.get('meta', 'lines')) as BuiltLine[]) ?? []
    for (const g of await d.getAll('games')) this.games.set(g.id, g)
    for (const e of await d.getAll('entries')) this.entries.set(e.id, e)
    const keys = await d.getAllKeys('public')
    const values = await d.getAll('public')
    keys.forEach((k, i) => this.publicCache.set(k, values[i]))
    await this.recheckSlips()
    await this.shortenGames()
    this.reconnect()
    this.ready = true
    this.changed()
  }

  /** A restored backup brings no record of when its Chess.com games were fetched. */
  private reconnect() {
    if (this.lastSync) return
    const fetched = [...this.games.values()].filter((g) => g.id.startsWith('https://www.chess.com/'))
    this.lastSync = Math.max(0, ...fetched.map((g) => g.endTime))
  }

  /** Games in which a fine move was blamed are checked again. */
  private async recheckSlips() {
    await this.putGames([...this.games.values()].filter((g) => g.analysis && blamesSlip(g.analysis)).map((g) => ({ ...g, analysis: undefined })))
  }

  /** Keeps results that still hold after the opening length went down. */
  private async shortenGames() {
    const fits = [...this.games.values()].flatMap((g) => {
      const analysis = g.analysis && shorten(g.analysis, this.settings)
      return analysis ? [{ ...g, analysis }] : []
    })
    await this.putGames(fits)
  }

  private async putGames(games: Game[]) {
    if (!games.length) return
    const tx = (await db()).transaction('games', 'readwrite')
    for (const g of games) {
      this.games.set(g.id, g)
      void tx.store.put(g)
    }
    await tx.done
  }

  async saveSettings(patch: Partial<Settings>) {
    const renamed =
      patch.username !== undefined &&
      patch.username.trim().toLowerCase() !== this.settings.username.trim().toLowerCase()
    this.settings = { ...this.settings, ...patch }
    if (patch.lichessToken !== undefined) {
      this.publicPausedUntil = 0
      this.publicNotice = ''
      this.mastersLocked = false
    }
    this.changed()
    const d = await db()
    await d.put('meta', this.settings, 'settings')
    if (patch.openingMoves !== undefined) {
      await this.shortenGames()
      this.changed()
    }
    if (renamed || patch.months !== undefined) {
      this.months = []
      await d.put('meta', [], 'months')
    }
  }

  saveDrill(patch: Partial<DrillSettings>) {
    return this.saveSettings({ drill: { ...this.settings.drill, ...patch } })
  }

  /** Keeps an opening at the top of the lists, or stops doing so. */
  togglePin(pin: Pin) {
    return this.saveSettings({ pinned: togglePin(this.settings.pinned, pin) })
  }

  // ---- Games -----------------------------------------------------------------

  /** Newest games that match the filters in Settings. */
  get activeGames(): Game[] {
    return this.derive('active', () => {
      const s = this.settings
      return [...this.games.values()]
        .filter((g) => s.timeClasses.includes(g.timeClass) && (!s.ratedOnly || g.rated))
        .sort((a, b) => b.endTime - a.endTime)
        .slice(0, s.maxGames)
    })
  }

  private async addGames(games: Game[]): Promise<number> {
    const fresh = games.filter((g) => !this.games.has(g.id)).sort((a, b) => a.endTime - b.endTime)
    if (!fresh.length) return 0
    const d = await db()
    const tx = d.transaction('games', 'readwrite')
    for (const g of fresh) {
      this.games.set(g.id, g)
      void tx.store.put(g)
    }
    await tx.done
    // Real games count as reviews of positions you have already recorded.
    for (const g of fresh) {
      const known = (key: string, uci: string) =>
        this.model(g.color).corrections.get(key)?.mistakes.some((m) => m.mistake.uci === uci) ?? false
      const reviewed = reviewFromGame(g, (key) => this.entries.get(entryId(g.color, key)), known)
      for (const e of reviewed) await this.putEntry(e)
    }
    this.changed()
    return fresh.length
  }

  /**
   * Fetches new games. Give a player to change whose games these are, which only happens
   * once they are found, and replaces the games already here unless told to add to them.
   */
  async sync(player = this.settings.username, add = false) {
    const username = player.trim()
    const renamed = username.toLowerCase() !== this.settings.username.trim().toLowerCase()
    if (!username || (this.busy && !renamed)) return
    // No point in finishing a check of the wrong player's games.
    while (this.busy) {
      this.stop()
      await new Promise((r) => setTimeout(r, 100))
    }
    await this.work(async () => {
      this.report('Fetching your games from Chess.com', 0, 0)
      const started = new Date()
      const current = `${started.getUTCFullYear()}/${String(started.getUTCMonth() + 1).padStart(2, '0')}`
      let added = 0
      await fetchGames({
        username, months: this.settings.months, skip: new Set(renamed ? [] : this.months),
        onFound: async () => {
          if (!renamed) return
          if (!add) {
            this.games.clear()
            await (await db()).clear('games')
          }
          await this.saveSettings({ username })
        },
        onMonth: async (month, games) => {
          added += await this.addGames(games)
          this.report(`Fetched ${added} new games`, 0, 0)
          // The current month will get more games, so it is never treated as complete.
          if (month !== current) this.months.push(month)
        },
      })
      this.lastSync = Date.now()
      const d = await db()
      await d.put('meta', this.months, 'months')
      await d.put('meta', this.lastSync, 'lastSync')
      await this.analyzeAll()
    })
  }

  /** The name is kept only if the file really has games by that player. */
  async importPgn(text: string, player: string): Promise<{ found: number; added: number }> {
    const parts = splitPgn(text)
    const games: Game[] = []
    let added = 0
    await this.work(async () => {
      for (let i = 0; i < parts.length; i++) {
        const g = gameFromPgn(parts[i], player.trim())
        if (g) games.push(g)
        if (i % 25 === 0) {
          this.report('Reading games', i, parts.length)
          await new Promise((r) => setTimeout(r))
        }
      }
      if (!games.length) return
      if (player.trim().toLowerCase() !== this.settings.username.toLowerCase()) await this.saveSettings({ username: player.trim() })
      added = await this.addGames(games)
      await this.analyzeAll()
    })
    return { found: games.length, added }
  }

  // ---- Analysis --------------------------------------------------------------

  /** Engine search with results kept, so no position is analyzed twice. */
  private inFlight = new Map<string, ReturnType<Search>>()
  search: Search = (key, o) => {
    const id = `${key}|${o.depth}|${o.multipv ?? 1}|${o.only ?? ''}`
    const running = this.inFlight.get(id)
    if (running) {
      if (o.urgent) this.pool?.hurry(key, o)
      return running
    }
    const run = (async () => {
      // Saved results are a shortcut, so carry on without them if storage fails.
      const hit = await db().then((d) => d.get('evals', id)).catch(() => undefined)
      if (hit) return hit
      const lines = await this.engines().search(key, o)
      if (lines.length) await db().then((d) => d.put('evals', lines, id)).catch(() => {})
      return lines
    })()
    this.inFlight.set(id, run)
    void run.finally(() => this.inFlight.delete(id)).catch(() => {})
    return run
  }

  private engines() {
    return (this.pool ??= new EnginePool(
      () => workerTransport((m) => this.fail(`Stockfish stopped working: ${m}`)),
      engineCount(),
    ))
  }

  /** Kept until the app closes, so stepping back shows what was found before. */
  private seen = new Map<string, Live>()

  /** Reports Stockfish's best moves as it finds them. Returns a function that stops it. */
  live(key: string, show: (live: Live) => void): () => void {
    let best = this.seen.get(key)
    if (best) show(best)
    if (best?.done) return () => {}
    const legal = new Chess(fenOf(key)).moves().length
    const update = (next: Live) => {
      // A search that was pushed aside starts again, so wait until it is further than before.
      if (next.depth < (best?.depth ?? 0)) return
      best = next
      this.seen.set(key, next)
      show(next)
    }
    if (!legal) {
      update({ key, lines: [], depth: 0, done: true })
      return () => {}
    }
    let reached = 0
    const { result, stop } = this.engines().live(key, { depth: LIVE_DEPTH, multipv: Math.min(LIVE_LINES, legal) }, (lines, d) => {
      reached = d
      if (d >= LIVE_FROM) update({ key, lines, depth: d, done: false })
    })
    void result.then((lines) => {
      if (!lines) return
      // What was found before may have been deeper. Either way, this is as far as it goes.
      update(best && best.depth > reached ? { ...best, done: true } : { key, lines, depth: reached, done: true })
    })
    return stop
  }

  /**
   * What live analysis says a move costs, once it has looked deeper than the usual check.
   * It keeps changing as the analysis goes on.
   */
  liveJudgement(key: string, uci: string): Judgement | null {
    const before = this.seen.get(key)
    if (!before?.lines.length || before.depth < this.settings.deepDepth) return null
    const [best] = before.lines
    let played = before.lines.find((l) => l.uci === uci)
    if (!played) {
      const next = play(key, uci)
      const after = next && this.seen.get(next.key)
      if (!after?.lines.length || after.depth < this.settings.deepDepth) return null
      // The position after it is scored for the other side.
      const [{ cp, mate, pv }] = after.lines
      played = { uci, pv: [uci, ...pv], ...(mate !== undefined ? { mate: -mate } : { cp: -(cp ?? 0) }) }
    }
    return { loss: Math.max(0, winPct(best) - winPct(played)), after: winPct(played), best, played }
  }

  get pending(): number {
    const sig = analysisSig(this.settings)
    return this.activeGames.filter((g) => g.analysis?.sig !== sig).length
  }

  analyze() {
    return this.work(() => this.analyzeAll())
  }

  /** True after you pressed Pause, until you start a check yourself. */
  get paused() {
    return this.stopped
  }

  stop() {
    this.stopped = true
  }

  private async analyzeAll() {
    const s = this.settings
    const sig = analysisSig(s)
    const queue = this.activeGames.filter((g) => g.analysis?.sig !== sig)
    const total = queue.length
    let done = 0
    this.report('Checking games', 0, total)
    const worker = async () => {
      while (queue.length && !this.stopped) {
        await this.analyzeGame(queue.shift()!, s, sig)
        this.report('Checking games', ++done, total)
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
    // Positions recorded before are kept; only missing ones need a move chosen.
    if (!this.stopped) void this.prefetchPublic().catch(() => {})
  }

  private async analyzeGame(game: Game, s: Settings, sig: string) {
    const approved = (key: string, uci: string) => {
      const e = this.entries.get(entryId(game.color, key))
      return (!!e && isGood(e, uci)) || this.chose(game.color, key, uci)
    }
    let mistake: Mistake | null
    try {
      mistake = await findMistake(this.search, game, s, approved)
    } catch (e) {
      // The game stays unchecked, to be tried again next time.
      if (e instanceof NoAnswer) return
      throw e
    }
    if (mistake) {
      const id = entryId(game.color, mistake.key)
      const existing = this.entries.get(id)
      if (!existing) {
        await this.record(game.color, mistake.key, mistake.uci)
        if (!this.entries.has(id)) return
      } else if (game.endTime > existing.createdAt && !existing.history.some((h) => h.at === game.endTime)) {
        // A new kind of mistake in a position you had already studied.
        await this.putEntry(grade(existing, false, game.endTime, 'game'))
      }
    }
    const next = { ...game, analysis: { sig, mistake } }
    this.games.set(game.id, next)
    await (await db()).put('games', next)
  }

  /** Works out the move to learn in a position and saves it. */
  private async record(color: Color, key: string, avoid?: string) {
    const mine = new Map(
      [...(this.model(color).nodes.get(key)?.moves.values() ?? [])].map((m) => [m.uci, m.games]),
    )
    const strong = (await this.getPublic(key, 'masters')) ?? []
    const choice = await chooseMove(this.search, key, mine, strong, this.settings, avoid)
    const id = entryId(color, key)
    if (!choice || this.entries.has(id)) return
    const now = Date.now()
    await this.putEntry({ id, color, key, ...choice, card: newCard(now), history: [], createdAt: now })
  }

  /** Checks a move played in a drill, ahead of any background analysis. */
  judge(key: string, uci: string): Promise<Judgement | null> {
    return judge(this.search, key, uci, this.settings, true)
  }

  /** Reasons a move is bad, compared with the move to play instead. */
  async explain(color: Color, key: string, ply: number, badMove: string, goodMove: string): Promise<Explanation> {
    const depth = this.settings.deepDepth
    const [[bad], [good]] = await Promise.all([
      this.search(key, { depth, only: badMove, urgent: true }),
      this.search(key, { depth, only: goodMove, urgent: true }),
    ])
    if (!bad) return { facts: [], line: [badMove] }
    return explain({
      key, ply, color, bad: bad.pv, good: good?.pv ?? [], after: winPct(bad),
      mateIn: bad.mate !== undefined && bad.mate < 0 ? -bad.mate : undefined,
    })
  }

  /** A sensible reply from Stockfish, varied so practice lines differ. */
  async engineReply(key: string): Promise<{ uci: string; san: string } | null> {
    const lines = await this.search(key, { depth: this.settings.quickDepth, multipv: 4, urgent: true })
    if (!lines.length) return null
    const best = winPct(lines[0])
    const near = lines.filter((l) => best - winPct(l) <= 3)
    const pick = near[pickWeighted(near.map((l) => Math.exp(winPct(l) - best)))]
    const move = play(key, pick.uci)
    return move && { uci: move.uci, san: move.san }
  }

  /**
   * Plays the opponent's move: weighted by your games and public ones, as set in the drill
   * options, or Stockfish's choice where there are none. Null if nothing is left. Your lines
   * have no say, so you also meet what they don't cover. To practice the lines themselves, pass follow.
   * Takes the positions of the line so far, the one to reply in last.
   */
  async reply(color: Color, path: string[], follow = false): Promise<Reply | null> {
    const key = path.at(-1)!
    const { drill, threshold } = this.settings
    await Promise.race([this.getPublic(key, 'near', { soon: true }).catch(() => {}), new Promise((r) => setTimeout(r, LOOKUP_WAIT))])
    const model = this.model(color)
    const items = this.items().filter((i) => i.entry.color === color)
    // Once Lichess is connected, only its players count. Where it has none, Stockfish takes over.
    const usual = replyOdds(model, key, this.publicLookup).filter((o) => o.from === 'lichess' || !this.publicReady)
    const all = lineOdds(usual, items, model, drill, threshold)
    const set = this.setMoves(color, key)
    // Taking turns gets through all of your lines.
    const fromLines = (): Reply => {
      const next = set[(set.findIndex((m) => m.uci === this.lastSet.get(entryId(color, key))) + 1) % set.length]
      return { uci: next.uci, odds: all, set: true }
    }
    if (follow && set.length) return fromLines()
    const odds = towards(all, path, pickedFor(drill, color), this.activeGames.filter((g) => g.color === color), replyOdds(model, key, () => undefined))
    if (odds.length) return { uci: odds[pickWeighted(odds.map((o) => o.chance))].uci, odds }
    const move = drill.keepGoing ? await this.engineReply(key) : null
    if (move) return { uci: move.uci, odds: [] }
    // Better than stopping in the middle of a line you saved.
    return set.length ? fromLines() : null
  }

  /** The reply last played in each position your lines cover. */
  private lastSet = new Map<string, string>()
  /** Call once a reply is on the board, so the next one can come from another line. */
  replied(color: Color, key: string, uci: string) {
    this.lastSet.set(entryId(color, key), uci)
  }

  /** Checked games of any age that match the filters, newest first. */
  get checkedGames(): Game[] {
    return this.derive('checked', () => {
      const s = this.settings
      const sig = analysisSig(s)
      return [...this.games.values()]
        .filter((g) => g.analysis?.sig === sig && s.timeClasses.includes(g.timeClass) && (!s.ratedOnly || g.rated))
        .sort((a, b) => b.endTime - a.endTime)
    })
  }

  // ---- Repertoire ------------------------------------------------------------

  private async putEntry(e: Entry) {
    this.entries.set(e.id, e)
    await (await db()).put('entries', e)
  }

  entry(color: Color, key: string) {
    return this.entries.get(entryId(color, key))
  }

  async gradeEntry(id: string, ok: boolean) {
    const e = this.entries.get(id)
    if (!e) return
    await this.putEntry(grade(e, ok, Date.now(), 'drill'))
    this.changed()
  }

  async acceptMove(id: string, uci: string) {
    const e = this.entries.get(id)
    if (!e || isGood(e, uci)) return
    await this.putEntry({ ...e, accepted: [...e.accepted, uci] })
    this.changed()
  }

  /** Makes a move yours, overriding the suggestion. */
  async setMove(color: Color, key: string, uci: string) {
    const played = play(key, uci)
    if (!played) return
    const id = entryId(color, key)
    const old = this.entries.get(id)
    const now = Date.now()
    if (old?.uci === uci) return
    await this.putEntry({
      id, color, key, uci, san: played.san, source: 'manual', line: [played.san],
      accepted: old ? [old.uci, ...old.accepted].filter((u) => u !== uci) : [],
      card: newCard(now), history: [], createdAt: now,
    })
    this.changed()
    const [line] = await this.search(key, { depth: this.settings.quickDepth, only: uci, urgent: true })
    const saved = this.entries.get(id)
    if (!line || saved?.uci !== uci) return
    await this.putEntry({ ...saved, line: toSan(key, line.pv) })
    this.changed()
  }

  /** Your own pick, or a leftover suggestion that no drill uses any more. */
  canRemove(e: Entry): boolean {
    if (this.setMoves(e.color, e.key).length) return false
    return e.source === 'manual' || !this.model(e.color).corrections.has(e.key)
  }

  /** Takes back a move you chose. Where you have gone wrong before, a suggestion replaces it. */
  async removeMove(color: Color, key: string) {
    const id = entryId(color, key)
    if (!this.entries.delete(id)) return
    this.changed()
    await (await db()).delete('entries', id)
    const mistakes = this.model(color).corrections.get(key)?.mistakes
    if (!mistakes) return
    const [worst] = [...mistakes].sort((a, b) => b.games.length - a.games.length)
    await this.record(color, key, worst.mistake.uci)
    this.changed()
  }

  // ---- Lines you built -------------------------------------------------------

  /** The moves your lines set in a position, for whoever is to move there. */
  setMoves(color: Color, key: string): SetMove[] {
    return setAt(this.lines, color, key)
  }

  /** The moves you chose yourself in a position, in a line or as your go-to move. Empty if none. */
  chosen(color: Color, key: string): string[] {
    const set = this.setMoves(color, key)
    if (set.length) return set.map((m) => m.uci)
    const entry = this.entry(color, key)
    return entry?.source === 'manual' ? [entry.uci] : []
  }

  /** The openings drills start from: those your games went through, or only the ones you picked. */
  starts(color: Color): Start[] {
    const all = this.derive(`starts-${color}`, () => openingStarts(this.activeGames, color, Date.now()))
    const { openings, lineMoves } = this.settings.drill
    const picked = pickedFor({ openings }, color)
    // One that takes too long to reach would leave nothing to play.
    return all.filter((o) => (!picked.length || picked.includes(o.family)) && o.sans.length <= lineMoves * 2 - 4)
  }

  /** Whether a move is right because you picked it: one you set, or one that opens a line of yours. */
  chose(color: Color, key: string, uci: string): boolean {
    return this.chosen(color, key).includes(uci) || opensLine(this.lines, color, key, uci)
  }

  private async saveLines(lines: BuiltLine[]) {
    this.lines = lines
    this.changed()
    await (await db()).put('meta', lines, 'lines')
  }

  /** The entry for a move set by a line, keeping other moves that were fine, except one that goes. */
  private entryFor(line: BuiltLine, m: SetMove, gone?: string): Entry {
    const id = entryId(line.color, m.key)
    const old = this.entries.get(id)
    const now = Date.now()
    return {
      id, color: line.color, key: m.key, uci: m.uci, san: m.san, source: 'manual', line: line.sans.slice(m.ply),
      accepted: old ? [...new Set([old.uci, ...old.accepted])].filter((u) => u !== m.uci && u !== gone) : [],
      card: newCard(now), history: [], createdAt: now,
    }
  }

  /** Saves a line, in place of any it only makes longer. Your moves in it become the answers in drills, and the opponent's the replies when you practice it. */
  async addLine(l: Pick<BuiltLine, 'color' | 'opening' | 'start' | 'sans'>) {
    const id = lineId(l)
    if (this.lines.some((x) => covers(x, l))) return
    const shorter = this.lines.filter((x) => covers(l, x))
    const line: BuiltLine = { ...l, id, createdAt: shorter[0]?.createdAt ?? Date.now(), before: Object.assign({}, ...shorter.map((x) => x.before)) }
    const entries: Entry[] = []
    for (const m of setBy(line)) {
      if (!m.yours) continue
      const old = this.entry(l.color, m.key)
      if (old && !this.setMoves(l.color, m.key).length) line.before[m.key] = old
      if (old?.uci !== m.uci) entries.push(this.entryFor(line, m))
      else if (shorter.length) entries.push({ ...old, line: line.sans.slice(m.ply) })
    }
    for (const e of entries) await this.putEntry(e)
    await this.saveLines(shorter.length ? this.lines.flatMap((x) => (x === shorter[0] ? [line] : shorter.includes(x) ? [] : [x])) : [...this.lines, line])
  }

  /** Removes a line and puts back what it replaced. Returns a way to undo that. */
  async removeLine(id: string): Promise<() => Promise<void>> {
    const line = this.lines.find((l) => l.id === id)
    if (!line) return async () => {}
    const mine = setBy(line).filter((m) => m.yours)
    const lines = this.lines
    const entries = mine.map((m) => [entryId(line.color, m.key), this.entry(line.color, m.key)] as const)

    let rest = lines.filter((l) => l !== line)
    const replaced: string[] = []
    for (const m of mine) {
      const others = setAt(rest, line.color, m.key)
      const before = line.before[m.key]
      const entry = this.entry(line.color, m.key)
      if (others.length) {
        const heir = rest.find((l) => l.color === line.color && setBy(l).some((x) => x.key === m.key))!
        // Another line still sets a move here, so it takes over what to put back.
        if (before) rest = rest.map((l) => (l === heir ? { ...l, before: { ...l.before, [m.key]: before } } : l))
        if (!others.some((o) => o.uci === entry?.uci)) await this.putEntry(this.entryFor(heir, others[0], m.uci))
        else if (entry && !others.some((o) => o.uci === m.uci)) await this.putEntry({ ...entry, accepted: entry.accepted.filter((u) => u !== m.uci) })
      } else if (!before) replaced.push(m.key)
      else if (before.uci !== entry?.uci) await this.putEntry(before)
    }
    await this.saveLines(rest)
    for (const key of replaced) await this.removeMove(line.color, key)

    return async () => {
      for (const [, e] of entries) if (e) await this.putEntry(e)
      await this.saveLines(lines)
    }
  }

  model(color: Color): Model {
    return this.derive(`model-${color}`, () => buildModel(this.activeGames, color, Date.now()))
  }

  private lookup = (id: string) => this.entries.get(id)

  reach(color: Color): Map<string, number> {
    return this.derive(`reach-${color}`, () =>
      reachChances(this.model(color), this.lookup, this.publicLookup),
    )
  }

  items(): Item[] {
    return this.derive('items', () =>
      (['w', 'b'] as const)
        .flatMap((c) => listItems(this.model(c), this.lookup, this.reach(c), (key, uci) => this.chose(c, key, uci)))
        .sort((a, b) => b.priority - a.priority),
    )
  }

  /** Your games to play through again. */
  recap() {
    return this.derive('recap', () => {
      const live = new Map(this.items().map((i) => [i.entry.id, new Set(i.correction.mistakes.map((m) => m.mistake.uci))]))
      return recapOf(this.activeGames, (g) => !!live.get(entryId(g.color, g.analysis!.mistake!.key))?.has(g.analysis!.mistake!.uci))
    })
  }

  /** Takes games off that list, once you have got them right. */
  async finishRecap(games: Game[]) {
    await this.putGames(games.flatMap(({ id }) => {
      const g = this.games.get(id)
      return g?.analysis?.mistake ? [{ ...g, recapped: g.analysis.mistake.key }] : []
    }))
    this.changed()
  }

  /**
   * What Review asks: your mistakes, and your own moves from the lines you built. Kept apart
   * from items, which steer the opponent's replies, as saved lines must not.
   */
  reviewItems(): Item[] {
    return this.derive('review', () => {
      const items = this.items()
      const skip = new Set(items.map((i) => i.entry.id))
      const saved = (['w', 'b'] as const)
        .flatMap((c) => savedItems(this.model(c), this.lines, this.lookup, this.reach(c), skip, this.settings.threshold))
      return [...items, ...saved].sort((a, b) => b.priority - a.priority)
    })
  }

  /** Positions you often reach with no move set, for both colors. */
  gaps(): Gap[] {
    return this.derive('gaps', () =>
      (['w', 'b'] as const)
        .flatMap((c) => findGaps(this.model(c), this.lines, this.lookup, this.publicLookup))
        .sort((a, b) => b.reach - a.reach),
    )
  }

  /** Where a game left your lines, if it got to one. */
  left(g: Game): Left | null {
    const index = this.derive(`set-${g.color}`, () => {
      const at = new Map<string, SetMove[]>()
      for (const l of this.lines) if (l.color === g.color) for (const m of setBy(l)) at.set(m.key, [...(at.get(m.key) ?? []), m])
      return at
    })
    if (!index.size) return null
    const left = leftLine(g, (key) => index.get(key) ?? [], this.settings.openingMoves)
    return left && { ...left, line: [...new Set(left.line)] }
  }

  isHabit(color: Color, key: string, uci: string): boolean {
    return (this.model(color).nodes.get(key)?.moves.get(uci)?.good ?? 0) > 0
  }

  // ---- Public games ----------------------------------------------------------

  get publicReady() {
    return !!this.settings.lichessToken.trim()
  }

  /** Your average rating over your newest games, and how many those are. Null when no game has one. */
  get rating(): { value: number; games: number } | null {
    return this.derive('rating', () => {
      const recent = this.activeGames.slice(0, 30).map((g) => g.userRating).filter(Boolean)
      return recent.length ? { value: Math.round(recent.reduce((a, b) => a + b, 0) / recent.length), games: recent.length } : null
    })
  }

  private get ratings(): number[] {
    return bucketsFor(this.rating?.value ?? 0)
  }

  /** The Lichess ratings that count as near yours. */
  get publicBand() {
    return bandOf(this.ratings)
  }

  private publicId(key: string, who: Who) {
    const kind = who === 'masters' ? who : who === 'strong' ? `${STRONG.ratings}/${STRONG.speeds}` : `${this.ratings}/${this.settings.timeClasses}`
    return `${kind}|${key}`
  }

  publicLookup: PublicLookup = (key) => this.publicCache.get(this.publicId(key, 'near'))

  strongLookup: PublicLookup = (key) => this.publicCache.get(this.publicId(key, 'strong'))
  mastersLookup: PublicLookup = (key) => this.publicCache.get(this.publicId(key, 'masters'))

  /** Lets you ask again after a failure, unless Lichess said to wait. */
  retryPublic() {
    if (this.publicSlow) return
    this.publicPausedUntil = 0
    this.publicNotice = ''
    this.changed(false)
  }
  /** Lichess said to wait, so asking again right away is no use. */
  publicSlow = false
  private publicEased = false
  /** How long until Lichess may be asked again, in ms. */
  get publicWait() {
    return Math.max(0, this.publicPausedUntil - Date.now())
  }

  /**
   * Public move counts, from the cache or Lichess. Undefined when unavailable. Ask for results
   * to replace counts kept without them, and soon to go ahead of what is waiting.
   * Nothing is asked once wanted says the answer is no longer of use.
   */
  async getPublic(key: string, who: Who = 'near', { results = false, soon = false, wanted = (): boolean => true } = {}): Promise<PublicMove[] | undefined> {
    const id = this.publicId(key, who)
    const complete = (moves?: PublicMove[]) => !!moves && (!results || moves.every((m) => m.white !== undefined))
    const hit = this.publicCache.get(id)
    if (complete(hit)) return hit
    const open = () => this.publicReady || (who === 'masters' && !this.mastersLocked)
    if (!open() || Date.now() < this.publicPausedUntil) return hit
    return this.queuePublic(async () => {
      const again = this.publicCache.get(id)
      if (complete(again) || !wanted() || !open() || Date.now() < this.publicPausedUntil) return again
      try {
        const moves = await fetchPublic(
          key, this.settings.lichessToken.trim(),
          who === 'masters' ? { masters: true } : who === 'strong' ? STRONG : { ratings: this.ratings, speeds: this.settings.timeClasses },
        )
        this.publicCache.set(id, moves)
        this.publicNotice = ''
        this.publicSlow = false
        await (await db()).put('public', moves, id)
        return moves
      } catch (e) {
        if (!(e instanceof ExplorerError)) throw e
        if (!this.publicReady && (e.status === 401 || e.status === 403)) {
          this.mastersLocked = true
          this.changed(false)
          return again
        }
        this.publicSlow = e.status === 429
        this.publicEased ||= this.publicSlow
        this.publicPausedUntil = Date.now() + (this.publicSlow ? PUBLIC_PAUSE : PUBLIC_RETRY)
        this.publicNotice = e.message
        this.changed()
        return again
      } finally {
        this.publicAsked = Date.now()
      }
    }, soon)
  }

  /** Lichess allows one request at a time, with some rest in between. */
  private publicQueue: { run: () => Promise<unknown>; soon: boolean }[] = []
  private publicBusy = false
  private publicAsked = 0
  private publicWake = () => {}
  private queuePublic<T>(job: () => Promise<T>, soon: boolean): Promise<T> {
    return new Promise((resolve, reject) => {
      const run = () => job().then(resolve, reject)
      if (soon) this.publicQueue.unshift({ run, soon })
      else this.publicQueue.push({ run, soon })
      this.publicWake()
      void this.nextPublic()
    })
  }
  private async nextPublic() {
    if (this.publicBusy) return
    this.publicBusy = true
    while (this.publicQueue.length) {
      const rest = (this.publicQueue[0].soon ? REST_SOON : REST) * (this.publicEased ? EASE : 1)
      const left = this.publicAsked + rest - Date.now()
      // Something more urgent may come in meanwhile.
      if (left > 0) await new Promise<void>((done) => {
        this.publicWake = done
        setTimeout(done, left)
      })
      else await this.publicQueue.shift()!.run()
    }
    this.publicBusy = false
  }

  /** Loads public odds for the opponent positions you are most likely to reach, a few at a time in the background. */
  private ahead = false
  private async prefetchPublic(limit = 30) {
    if (!this.publicReady || this.ahead) return
    this.ahead = true
    try {
      const wanted = (['w', 'b'] as const)
        .flatMap((c) => [...this.reach(c)].filter(([key]) => turnOf(key) !== c))
        .filter(([key]) => !this.publicLookup(key))
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
      for (const [key] of wanted) {
        await new Promise((r) => setTimeout(r, REST_AHEAD))
        if (this.stopped || !(await this.getPublic(key))) break
      }
    } finally {
      this.ahead = false
    }
  }

  /** Your next move in a line, if you have one on record. */
  expected(color: Color, key: string) {
    return yourMoves(this.model(color), key, this.lookup)
  }

  async reset() {
    const d = await db()
    for (const name of ['games', 'entries', 'evals', 'public', 'meta'] as const) await d.clear(name)
    location.reload()
  }

  // ---- Backup ----------------------------------------------------------------

  async backup(): Promise<string> {
    // The token is a secret, so it stays out of the file.
    const settings = { ...this.settings, lichessToken: '' }
    return JSON.stringify({
      app: 'opening-trainer', version: 1, settings,
      games: [...this.games.values()], entries: [...this.entries.values()], lines: this.lines,
    })
  }

  /** Reads a backup without changing anything. */
  openBackup(text: string): Backup {
    let data: Backup & { app?: string }
    try {
      data = JSON.parse(text)
    } catch {
      throw new Error("That file isn't a backup from this app.")
    }
    if (data?.app !== 'opening-trainer' || !Array.isArray(data.games) || !Array.isArray(data.entries))
      throw new Error("That file isn't a backup from this app.")
    return data
  }

  /** Puts a backup in place of everything here. */
  async restore(data: Backup) {
    const d = await db()
    const tx = d.transaction(['games', 'entries'], 'readwrite')
    void tx.objectStore('games').clear()
    void tx.objectStore('entries').clear()
    for (const g of data.games) void tx.objectStore('games').put(g)
    for (const e of data.entries) void tx.objectStore('entries').put(e)
    await tx.done
    this.games = new Map(data.games.map((g) => [g.id, g]))
    this.entries = new Map(data.entries.map((e) => [e.id, e]))
    await this.recheckSlips()
    await this.saveLines(data.lines ?? [])
    this.lastSync = 0
    this.reconnect()
    await d.put('meta', this.lastSync, 'lastSync')
    await this.saveSettings({ ...upgradeSettings(data.settings), lichessToken: this.settings.lichessToken })
  }

  // ---- Progress --------------------------------------------------------------

  get working() {
    return this.busy
  }

  dismissError() {
    this.error = ''
    this.changed()
  }

  private fail(text: string) {
    this.error = text
    this.changed()
  }

  private report(label: string, done: number, total: number) {
    this.progress = { label, done, total }
    // While games are being checked, refresh the lists now and then, not every time.
    this.changed(done % 10 === 0)
  }

  private async work(job: () => Promise<void>) {
    if (this.busy) return
    this.busy = true
    this.stopped = false
    this.error = ''
    this.changed()
    // Keep a phone's screen on while it works: a locked phone stops the engine.
    const lock = await navigator.wakeLock?.request('screen').catch(() => null)
    try {
      await job()
    } catch (e) {
      this.error = message(e)
    }
    void lock?.release()
    this.busy = false
    this.progress = null
    this.changed()
  }
}

export const store = new Store()

export function useStore(): Store {
  useSyncExternalStore(store.subscribe, store.snapshot)
  return store
}
