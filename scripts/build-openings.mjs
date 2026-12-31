// Regenerates src/data/openings.json: position key -> [ECO code, opening name].
// Names come from Lichess's opening tables, via the chess-openings-graph package.
import { writeFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { graph } from 'chess-openings-graph'

const out = {}
for (const o of graph.openings) {
  const c = new Chess()
  c.loadPgn(o.pgn)
  const key = c.fen().split(' ').slice(0, 4).join(' ')
  out[key] ??= [o.eco, o.name]
}
writeFileSync(new URL('../src/data/openings.json', import.meta.url), JSON.stringify(out) + '\n')
console.log(Object.keys(out).length, 'named positions')
