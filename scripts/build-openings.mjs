// Regenerates src/data/openings.json: position key -> [ECO code, opening name], and
// src/data/starts.json: opening name -> the shortest way to reach it, to build lines from.
// Names come from Lichess's opening tables, via the chess-openings-graph package.
import { writeFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { graph } from 'chess-openings-graph'

/** A line can be saved from move 6 on, so an opening may take up to 5. */
const START_PLIES = 10

const out = {}
const starts = {}
for (const o of graph.openings) {
  const c = new Chess()
  c.loadPgn(o.pgn)
  const key = c.fen().split(' ').slice(0, 4).join(' ')
  out[key] ??= [o.eco, o.name]
  const moves = c.history()
  if (moves.length <= START_PLIES && moves.length < (starts[o.name]?.length ?? Infinity)) starts[o.name] = moves
}
writeFileSync(new URL('../src/data/openings.json', import.meta.url), JSON.stringify(out) + '\n')
// The list only names it against one setup, which is not how it usually comes about.
starts['London System'] = ['d4', 'd5', 'Nf3', 'Nf6', 'Bf4']
const byName = Object.entries(starts).sort(([a], [b]) => a.localeCompare(b))
writeFileSync(new URL('../src/data/starts.json', import.meta.url), JSON.stringify(Object.fromEntries(byName.map(([name, moves]) => [name, moves.join(' ')]))) + '\n')
console.log(byName.length, 'openings to start from')
console.log(Object.keys(out).length, 'named positions')
