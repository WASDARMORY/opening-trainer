export type Color = 'w' | 'b'
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily'

/** The first opening mistake in a game, or null if the opening was clean. */
export interface Mistake {
  ply: number
  /** Position key where the mistake was made. */
  key: string
  uci: string
  san: string
  /** Win probability given up, in percentage points. */
  loss: number
  /** 'drift' is from older checks, which blamed the biggest of several small slips. */
  kind: 'mistake' | 'drift'
  /** How the opponent can take advantage, in SAN, starting with the bad move. */
  punish: string[]
}

export interface Analysis {
  /** Settings the analysis was made with; a different value means it is stale. */
  sig: string
  mistake: Mistake | null
}

export interface Game {
  id: string
  url?: string
  endTime: number
  timeClass: TimeClass
  rated: boolean
  color: Color
  userRating: number
  opponent: string
  result: 'win' | 'loss' | 'draw'
  /** Opening moves only (see STORED_PLIES). */
  ucis: string[]
  sans: string[]
  /** Position before each move, plus the one after the last. */
  keys: string[]
  eco: string
  opening: string
  analysis?: Analysis
}

export interface Card {
  stage: number
  due: number
  passes: number
  fails: number
}

export interface Review {
  at: number
  ok: boolean
  from: 'drill' | 'game'
}

export type MoveSource = 'played' | 'popular' | 'engine' | 'manual'

/** The move you should play in one position. */
export interface Entry {
  id: string
  color: Color
  key: string
  uci: string
  san: string
  source: MoveSource
  /** Other moves known to be fine here. */
  accepted: string[]
  /** How play may continue, in SAN, starting with the right move. */
  line: string[]
  card: Card
  history: Review[]
  createdAt: number
}

/** A line you built, playing both sides. Its moves are the set ones in their positions. */
export interface BuiltLine {
  id: string
  color: Color
  /** The opening it starts from. */
  opening: string
  /** How many of the moves belong to that opening, and so are not set. */
  start: number
  sans: string[]
  createdAt: number
  /** What you had on record in these positions before, to put back when the line goes. */
  before: Record<string, Entry>
}

/** One engine line. Scores are from the side to move's point of view. */
export interface EngineLine {
  uci: string
  cp?: number
  mate?: number
  pv: string[]
}

export interface SearchOptions {
  depth: number
  multipv?: number
  only?: string
  urgent?: boolean
}

/** What Stockfish thinks of a position so far. */
export interface Live {
  key: string
  /** Best moves first. Empty only when the game is over. */
  lines: EngineLine[]
  depth: number
  done: boolean
}

export type Search = (key: string, options: SearchOptions) => Promise<EngineLine[]>

/** Opponent (or master) move counts from a public database. */
export interface PublicMove {
  uci: string
  san: string
  games: number
  /** Games each side won. Missing from moves looked up before these were kept. */
  white?: number
  black?: number
}

export interface Factors {
  frequency: boolean
  cost: boolean
  weakness: boolean
}

export interface DrillSettings {
  color: Color | 'both'
  /** The only openings to play, as "w|Vienna Game". Empty means all of them. */
  openings: string[]
  ownGames: boolean
  publicGames: boolean
  recent: boolean
  keepRare: boolean
  dueOnly: boolean
  /** Positions never drilled before that Review brings in each day. */
  newPerDay: number
  evalBar: boolean
  /** Show Stockfish's best moves, as it finds them, while you build a line. */
  liveEngine: boolean
  /** How many moves a practice line can run. */
  lineMoves: number
  /** Have the opponent answer by itself while you explore the repertoire. */
  autoReply: boolean
  /** Let Stockfish reply once nobody's games reach the position. */
  keepGoing: boolean
  review: Factors
  line: Factors
}

/** An opening kept at the top, with the moves that reach it. */
export interface Pin {
  color: Color
  opening: string
  lead: string[]
}

export interface Settings {
  /** Raised when saved settings need a one-time change; see upgradeSettings. */
  version: number
  username: string
  months: number
  maxGames: number
  timeClasses: TimeClass[]
  ratedOnly: boolean
  /** Win-probability drop, in points, that counts as a mistake. */
  threshold: number
  /** How many of your own moves count as "the opening". */
  openingMoves: number
  quickDepth: number
  deepDepth: number
  lichessToken: string
  /** Games up to this time have been through "Fix my last games". */
  fixedUpTo: number
  /** Openings kept at the top, in the order you pinned them. */
  pinned: Pin[]
  drill: DrillSettings
}

export const DEFAULT_SETTINGS: Settings = {
  version: 3,
  username: '',
  months: 3,
  maxGames: 300,
  timeClasses: ['blitz', 'rapid', 'daily'],
  ratedOnly: false,
  threshold: 5,
  openingMoves: 6,
  quickDepth: 12,
  deepDepth: 18,
  lichessToken: '',
  fixedUpTo: 0,
  pinned: [],
  drill: {
    color: 'both',
    openings: [],
    ownGames: true,
    publicGames: true,
    recent: true,
    keepRare: true,
    dueOnly: true,
    newPerDay: 10,
    evalBar: true,
    liveEngine: true,
    lineMoves: 8,
    keepGoing: true,
    autoReply: true,
    review: { frequency: true, cost: true, weakness: true },
    line: { frequency: true, cost: false, weakness: false },
  },
}

type Saved = Partial<Omit<Settings, 'drill'>> & { drill?: Partial<DrillSettings> & { family?: string } }

/** Fills in anything missing from saved settings, and brings old ones up to date. */
export function upgradeSettings(saved: Saved = {}): Settings {
  // One opening used to be picked for both colors at once.
  const { family, ...drill } = saved.drill ?? {}
  const openings = family ? [`w|${family}`, `b|${family}`] : []
  const s: Settings = {
    ...DEFAULT_SETTINGS, ...saved,
    drill: { ...DEFAULT_SETTINGS.drill, openings, ...drill },
    version: DEFAULT_SETTINGS.version,
  }
  // Version 2 cut openings from 12 moves to 6. A length chosen since then is kept.
  if ((saved.version ?? 1) < 2) {
    s.openingMoves = Math.min(s.openingMoves, 6)
    s.drill.lineMoves = Math.min(s.drill.lineMoves, 6)
  }
  // Version 3 made practice lines 8 moves unless another length was chosen.
  if ((saved.version ?? 1) < 3 && s.drill.lineMoves === 6) s.drill.lineMoves = 8
  return s
}
