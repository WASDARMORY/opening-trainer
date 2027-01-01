// Writes src/data/ranks.json: main openings, most played by masters first, to list them in that order.
// Run with: node scripts/rank-openings.mjs. It asks Lichess about each one, which takes a few minutes.
import { readFileSync, writeFileSync } from 'node:fs'
import { Chess } from 'chess.js'

const starts = JSON.parse(readFileSync(new URL('../src/data/starts.json', import.meta.url)))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const found = []
for (const [name, moves] of Object.entries(starts)) {
  if (name.includes(':')) continue
  const chess = new Chess()
  for (const san of moves.split(' ')) chess.move(san)
  const url = `https://explorer.lichess.org/masters?moves=0&topGames=0&fen=${encodeURIComponent(chess.fen())}`
  let res = await fetch(url)
  // Lichess asks for a full minute's rest after too many questions.
  for (let tries = 0; res.status === 429 && tries < 3; tries++) {
    await wait(61_000)
    res = await fetch(url)
  }
  if (!res.ok) throw new Error(`${name}: ${res.status}`)
  const { white, draws, black } = await res.json()
  found.push([name, white + draws + black])
  await wait(300)
}
found.sort((a, b) => b[1] - a[1])
writeFileSync(new URL('../src/data/ranks.json', import.meta.url), JSON.stringify(found.map(([name]) => name)) + '\n')
console.log(found.slice(0, 45).map(([n, c]) => `${n} ${c}`).join(', '), '...', found.slice(-4).join(' | '))
