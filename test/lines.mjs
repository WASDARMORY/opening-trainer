// Builds, practices and removes lines in the built app, on a phone and a wide screen.
// Usage: node test/lines.mjs [folder for screenshots]
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { preview } from 'vite'
import { Chess } from 'chess.js'

const { chromium, devices } = createRequire(import.meta.url)('playwright')
const folder = process.argv[2]
const server = await preview({ preview: { port: 4197, strictPort: true }, logLevel: 'error' })
const browser = await chromium.launch()

const A = '1. e4 e5 2. Nc3 Nf6 3. f4 d5 4. fxe5 Nxe4 5. Nf3 Be7 6. d4'
const B = '1. e4 e5 2. Nc3 Nc6 3. f4 exf4 4. Nf3 g5 5. d4 g4 6. Bc4'
const movesOf = (pgn) => {
  const c = new Chess()
  c.loadPgn(pgn)
  return c.history({ verbose: true })
}

async function run(name, setup) {
  const context = await browser.newContext({ ...setup, serviceWorkers: 'block' })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(String(e)))
  const check = (ok, what) => {
    if (!ok) throw new Error('FAILED: ' + what)
    console.log(`ok  ${name}: ${what}`)
  }
  const shot = (what) => folder && page.screenshot({ path: `${folder}/lines-${name}-${what}.png` })
  const button = (n, exact = true) => page.getByRole('button', { name: n, exact })
  const square = (q) => page.locator(`[data-square="${q}"]`)
  const play = async (m) => {
    for (const q of [m.from, m.to]) await (setup.hasTouch ? square(q).tap() : square(q).click())
    await square(m.to).locator(`[data-piece="${m.color}${m.piece.toUpperCase()}"]`).waitFor()
  }
  const has = (m) => square(m.to).locator(`[data-piece="${m.color}${m.piece.toUpperCase()}"]`).waitFor()
  const settle = () => page.waitForTimeout(300)
  const entries = () => page.evaluate(() => new Promise((ok) => {
    const open = indexedDB.open('opening-trainer')
    open.onsuccess = () => {
      const all = open.result.transaction('entries').objectStore('entries').getAll()
      all.onsuccess = () => { open.result.close(); ok(all.result.map((e) => `${e.key.split(' ')[1]} ${e.san} ${e.source}`).sort()) }
    }
  }))
  try {
    await page.route('https://api.chess.com/**', (r) => r.abort())
    await page.route('https://explorer.lichess**', (r) => r.abort())
    await page.goto(server.resolvedUrls.local[0])
    await page.getByRole('navigation').getByRole('button', { name: 'Repertoire' }).click()
    await button('Add lines').waitFor()
    check((await page.locator('.squares').count()) === 0 && (await button('Practice lines').count()) === 0, 'the repertoire opens on your lines, not on a board')
    await shot('empty')
    await button('Add lines').click()
    await button(/^Italian Game/).waitFor()
    check((await page.locator('.opening-tile').count()) > 100 && await button(/^Alekhine Defense/).isVisible(), 'adding lines lists every opening')
    await page.locator('.opening-tile .mini use').first().waitFor()
    const order = await page.locator('.opening-tile strong').allInnerTexts()
    check(order.indexOf('Sicilian Defense') < order.indexOf('Vienna Game') && order.indexOf('Vienna Game') < order.indexOf('Amar Opening'), 'with a picture of each, most played first')
    await shot('choose')
    await page.getByLabel('Find an opening').fill('karo cann')
    check((await page.locator('.opening-tile strong').first().innerText()) === 'Caro-Kann Defense', 'finds an opening however it is spelled')
    await page.getByLabel('Find an opening').fill('vienna')
    await button('Vienna Game 1. e4 e5 2. Nc3').click()

    await square('c3').locator('[data-piece="wN"]').waitFor()
    check(await page.getByText("Opponent's move").isVisible(), 'starts after the moves of the opening')
    const [a, b] = [movesOf(A), movesOf(B)]
    let early = 0
    for (const m of a.slice(3)) {
      early += await button('Save line').count()
      await play(m)
    }
    await button('Save line').waitFor()
    check(!early && (await page.getByText('8 moves is a good length').isVisible()), 'a line can be saved from move 6, or go on')
    check(await page.getByText('Not castled · 2 pieces at home').isVisible(), 'and says how far your development is')
    const save = await button('Save line').boundingBox()
    if (setup.hasTouch) check(save.y + save.height < (await page.locator('.top').boundingBox()).y, 'Save is in reach without scrolling')
    await shot('finished')
    check((await entries()).length === 0, 'nothing is set before you save')
    await button('Save line').click()
    await page.getByText('Line saved').waitFor()
    check((await entries()).join() === 'w Nf3 manual,w d4 manual,w f4 manual,w fxe5 manual', `only your moves after the opening are set: ${await entries()}`)

    await button('Add another').click()
    await square('f6').locator('[data-piece]').waitFor({ state: 'detached' })
    check(await page.locator('.popular tr', { hasText: 'In your lines' }).getByRole('button', { name: 'Nf6' }).isVisible(), 'shows which replies you have already covered')
    await shot('building')
    // Stockfish watches as you build, and a wrong move can be taken back
    await play(a[3])
    await page.locator('.popular tbody tr').nth(2).waitFor()
    // In a position not seen yet, as it remembers how deep it got in the others
    await play({ from: 'a2', to: 'a3', color: 'w', piece: 'p' })
    await page.waitForFunction(() => /Depth \d+/.test(document.querySelector('.panel').innerText))
    const was = Number(/Depth (\d+)/.exec(await page.locator('.panel').innerText())[1])
    await page.waitForFunction((n) => Number(/Depth (\d+)/.exec(document.querySelector('.panel').innerText)?.[1]) > n, was, { timeout: 30_000 })
    check(true, `live analysis keeps going deeper than ${was}`)
    await button('Take back').click()
    await square('a2').locator('[data-piece="wP"]').waitFor()
    await page.locator('.popular tr.best').waitFor()
    check((await page.locator('.squares path[marker-end]').count()) === 3, 'and its best line is drawn on the board')
    await shot('best-line')
    await play({ from: 'd1', to: 'g4', color: 'w', piece: 'q' })
    await page.locator('.move-check.bad', { hasText: 'Better:' }).waitFor({ timeout: 20_000 })
    await shot('mistake')
    await play({ from: 'f6', to: 'g4', color: 'b', piece: 'n' })
    await button('Take back').click()
    await square('d1').locator('[data-piece="wQ"]').waitFor()
    check(await square('f6').locator('[data-piece="bN"]').isVisible(), 'flags a bad move, and takes back both it and the reply')
    await page.getByRole('switch', { name: 'Stockfish' }).click()
    check((await page.locator('.popular .cost, .squares path[marker-end]').count()) === 0, 'live analysis can be turned off')
    await page.getByRole('switch', { name: 'Stockfish' }).click()
    // Every board turns around, and moves still land where you tap
    const whiteBelow = async () => (await square('a1').boundingBox()).y > (await square('a8').boundingBox()).y
    check(await whiteBelow(), 'your side starts at the bottom')
    await button('Flip board').click()
    check(!(await whiteBelow()) && (await page.locator('.eval.flipped').count()) === 1, 'the board and eval bar flip')
    await play(a[4])
    await shot('flipped')
    await button('Flip board').click()
    check(await whiteBelow(), 'and flip back')
    await button('Reset to the position').click()
    await settle()
    // Going back and playing something else replaces the rest
    const other = movesOf('1. e4 e5 2. Nc3 Bc5 3. Nf3')
    for (const m of other.slice(3)) await play(m)
    await button('Reset to the position').click()
    await settle()
    for (const m of b.slice(3)) await play(m)
    await button('Save line').click()
    await page.getByText('Line saved').waitFor()
    await button('Done').click()
    const group = page.getByRole('region', { name: 'Vienna Game as White' })
    check((await group.locator('li').count()) === 2 && (await group.getByText('2... Nc6 3. f4 exf4 4. Nf3 g5 5. d4 g4 6. Bc4').isVisible()), 'lists both lines under their opening')
    await shot('list')

    // A line can be made longer, which replaces it
    const extend = group.getByRole('button', { name: /^Extend 2\.\.\. Nc6/ })
    await extend.click()
    await page.getByText('Play on to make it longer').waitFor()
    const more = movesOf(`${B} gxf3 7. O-O Bg7 8. Qxf3`)
    for (const m of more.slice(11)) await play(m)
    check(await page.getByText('Castled.').isVisible(), 'the builder sees you have castled')
    await shot('longer')
    await button('Save line').click()
    await page.getByText('Line saved').waitFor()
    await button('Done').click()
    await group.getByText('7. O-O Bg7 8. Qxf3').waitFor()
    check((await group.locator('li').count()) === 2 && (await extend.count()) === 0 && (await group.getByRole('button', { name: /^Extend/ }).count()) === 1, 'a longer line takes the place of the one it extends')

    // Practice: the opponent plays your replies, taking turns, and your set moves are the answers
    await group.getByRole('button', { name: 'Practice' }).click()
    const one = async (moves, first) => {
      await has(moves[3])
      if (first) {
        await settle()
        await square('g1').click()
        await square('f3').click()
        await page.getByText('Nf3 is fine, but not in your line. Try again').waitFor()
        check(await square('g1').locator('[data-piece]').isVisible(), 'a good move that is not the set one is asked for again')
        await shot('astray')
        await square('g1').click()
        await square('f3').click()
        await page.getByText('Your line has f4').waitFor()
      }
      for (let i = 4; i < moves.length; i += 2) {
        await page.getByText('Your move', { exact: true }).waitFor()
        await settle()
        await play(moves[i])
        if (moves[i + 1]) await has(moves[i + 1])
      }
      await page.getByText('Line finished').waitFor()
    }
    await has(a[3])
    check(/You set a move here\s+Nf6 is from your line/.test(await page.locator('.origin.line').innerText()), 'says when the drill follows your line')
    await one(a, true)
    check(await page.getByText('3 right').isVisible(), 'a move you needed a hint for is not counted as right')
    await shot('practiced')
    await button('Flip board').click()
    check(!(await whiteBelow()), 'a practice board flips too')
    await button('Next line').click()
    await one(more)
    check(await whiteBelow(), 'and the next line starts from your side again')
    check(await page.getByText('6 right').isVisible(), 'the next line is the other one, all the way to its end')
    await button('My lines').click()

    // The tab you are on closes what is open, however deep
    await group.getByRole('button', { name: 'Add a line' }).click()
    await page.getByText("Opponent's move").waitFor()
    await page.getByRole('navigation').getByRole('button', { name: 'Repertoire' }).click()
    await group.waitFor()
    await group.getByRole('button', { name: 'Add a line' }).click()
    await button('My lines').click()
    await group.waitFor()
    check(true, 'tapping the Repertoire tab leaves the builder, and going back still works after')

    // Kept after a reload, and in backups
    await page.reload()
    await page.getByRole('navigation').getByRole('button', { name: 'Repertoire' }).click()
    await group.waitFor()
    check((await group.locator('li').count()) === 2, 'lines are still there after a reload')

    // From the drill page too, where nothing runs until you choose
    await page.getByRole('navigation').getByRole('button', { name: 'Drill' }).click()
    await button('Play the line').click()
    check((await page.locator('.squares').count()) === 0 && (await button('Start').isVisible()), 'the drill page offers a choice first')
    await shot('setup')
    await button(/^Vienna Game/).click()
    await has(a[3])
    await button('Drills').click()
    await button('Start').waitFor()
    check(true, 'and can start your own lines')
    await page.getByRole('navigation').getByRole('button', { name: 'Repertoire' }).click()
    await group.waitFor()
    await group.waitFor()

    // Removing
    const before = (await entries()).join()
    await group.getByRole('button', { name: /^Remove 2\.\.\. Nf6/ }).click()
    await page.getByText('Line removed').waitFor()
    check((await group.locator('li').count()) === 1 && (await entries()).join() !== before, 'a line can be removed')
    await shot('removed')
    await button('Undo').click()
    await group.locator('li').nth(1).waitFor()
    await settle()
    check((await entries()).join() === before, 'and brought back')
    for (const n of [1, 0]) {
      await group.locator('li .icon-button').first().click()
      await page.waitForFunction((n) => document.querySelectorAll('.choices li').length === n, n)
    }
    await settle()
    check((await entries()).length === 0, 'removing every line leaves none of its moves set')

    // An opening as Black, left half way
    await button('Add lines').click()
    await button('Black').click()
    await button(/^Caro-Kann Defense/).click()
    await square('c6').locator('[data-piece="bP"]').waitFor()
    check(!(await whiteBelow()), 'as Black, the board starts with Black at the bottom')
    const caro = movesOf('1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 5. Ng3 Bg6 6. h4 h6')
    for (const m of caro.slice(2)) await play(m)
    await button('Save line').click()
    await page.goBack()
    await page.getByRole('region', { name: 'Caro-Kann Defense as Black' }).waitFor()
    check((await entries()).join().startsWith('b Bf5') && (await entries()).length === 5, 'works as Black, and swiping back returns to your lines')
    await button('Browse moves on the board').click()
    await page.getByText('Starting position').waitFor()

    // The rest of the app follows the lines too
    await button('Black').click()
    await page.getByText('Your move', { exact: true }).waitFor({ timeout: 20_000 })

    // Off your lines, Stockfish replies. The drill says so, and a line can be saved from there
    await page.getByRole('navigation').getByRole('button', { name: 'Drill' }).click()
    await button('Play the line').click()
    await button('White').click()
    await button('Start').click()
    const sign = page.locator('.origin')
    await sign.getByText('No move set here').waitFor()
    await play(a[0])
    await sign.getByText(/^Stockfish played /).waitFor({ timeout: 20_000 })
    await shot('off')
    await button('Save from here').click()
    await page.locator('.popular tr.best').first().waitFor()
    check((await page.locator('[data-square="e4"] [data-piece="wP"]').count()) === 1 && (await sign.count()) === 0, 'the builder opens at the same position')
    for (let i = 0; i < 9; i++) {
      await page.locator('.popular tr.best .link').first().click()
      await page.waitForFunction((n) => document.querySelectorAll('.line-moves button').length === n, i + 1)
      if (i < 8) await page.locator('.popular tr.best .link').first().waitFor()
    }
    const first = (await page.locator('.line-moves button').first().innerText()).replace(/^2\. /, '')
    await button('Save line').click()
    await page.getByText('Line saved').waitFor()
    await button('Done').click()
    await sign.getByText('You set a move here').waitFor()
    await shot('on')
    check((await entries()).filter((e) => e.startsWith('w ')).length === 5 && (await entries()).includes(`w ${first} manual`), 'and the drill carries on, now with your move set')
    await button('Drills').click()
    await button('Start').waitFor()
    check(!problems.length, 'no errors ' + problems.join(' | '))
    await context.close()
  } catch (e) {
    await shot('failed')
    console.error(name, String(e), problems, '\nOn screen:\n' + (await page.locator('main').innerText().catch(() => '')).replace(/\n([a-h]|\d)(?=\n)/g, '').slice(0, 900))
    process.exitCode = 1
  }
}

/** What you had before a line comes back when it goes, and backups carry lines. */
async function keeps() {
  const context = await browser.newContext({ viewport: { width: 1200, height: 860 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const check = (ok, what) => {
    if (!ok) throw new Error('FAILED: ' + what)
    console.log('ok  data: ' + what)
  }
  const keyAfter = (n) => movesOf(A)[n - 1].after.split(' ').slice(0, 4).join(' ')
  const entry = (key, uci, san, source) => ({
    id: `w|${key}`, color: 'w', key, uci, san, source, accepted: [], line: [san],
    card: { stage: 3, due: 5, passes: 3, fails: 0 }, history: [{ at: 1, ok: true, from: 'drill' }], createdAt: 1,
  })
  // One choice the line replaces, one it agrees with
  const had = [entry(keyAfter(4), 'g1f3', 'Nf3', 'manual'), entry(keyAfter(6), 'f4e5', 'fxe5', 'engine')]
  const file = (data) => ({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  const old = { app: 'opening-trainer', version: 1, settings: { version: 2 }, games: [], entries: had }
  const nav = (n) => page.getByRole('navigation').getByRole('button', { name: n, exact: true }).click()
  const save = async () => {
    await nav('Settings')
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()])
    return JSON.parse(readFileSync(await d.path(), 'utf8'))
  }
  const restore = async (data) => {
    await nav('Settings')
    await page.locator('input[accept="application/json"]').setInputFiles(file(data))
    await page.getByRole('button', { name: 'Replace' }).or(page.getByText('Backup restored')).first().waitFor()
    const replace = page.getByRole('button', { name: 'Replace' })
    if (await replace.count()) await replace.click()
    await page.getByText('Backup restored').waitFor()
  }
  const sorted = (b) => JSON.stringify([...b.entries].sort((x, y) => (x.id < y.id ? -1 : 1)))
  try {
    await page.route('https://api.chess.com/**', (r) => r.abort())
    await page.route('https://explorer.lichess**', (r) => r.abort())
    await page.goto(server.resolvedUrls.local[0])
    await restore(old)
    const start = await save()
    check(start.entries.length === 2 && start.lines.length === 0, 'a backup from before lines existed still restores')

    await nav('Repertoire')
    await page.getByRole('button', { name: 'Add lines' }).click()
    await page.getByRole('button', { name: /^Vienna Game/ }).click()
    for (const m of movesOf(A).slice(3)) {
      for (const q of [m.from, m.to]) await page.locator(`[data-square="${q}"]`).click()
      await page.locator(`[data-square="${m.to}"] [data-piece="${m.color}${m.piece.toUpperCase()}"]`).waitFor()
    }
    await page.getByRole('button', { name: 'Save line' }).click()
    await page.getByText('Line saved').waitFor()
    const built = await save()
    const at = (b, n) => b.entries.find((e) => e.key === keyAfter(n))
    check(at(built, 4).san === 'f4' && at(built, 4).accepted.includes('g1f3') && at(built, 6).history.length === 1, 'the line takes over, and a move it agrees with keeps its progress')
    check(built.lines.length === 1 && built.lines[0].opening === 'Vienna Game', 'a backup includes your lines')

    await nav('Repertoire')
    await page.getByRole('button', { name: /^Remove/ }).click()
    await page.getByText('Line removed').waitFor()
    await page.waitForTimeout(400)
    check(sorted(await save()) === sorted(start), 'removing it puts back exactly what you had')

    await restore(built)
    await nav('Repertoire')
    await page.getByRole('region', { name: 'Vienna Game as White' }).waitFor()
    check((await page.getByRole('region', { name: 'Vienna Game as White' }).locator('li').count()) === 1, 'and restoring the backup brings the line back')

    // A saved reply nobody would pick: only practicing the line plays it
    const sans = ['e4', 'f6', 'd4', 'e6', 'Nf3', 'd5', 'Nc3', 'Bb4', 'Bd3', 'Ne7', 'O-O']
    await restore({ ...old, entries: [], lines: [{ id: `w|1|${sans.join(' ')}`, color: 'w', opening: "King's Pawn Game", start: 1, sans, createdAt: 1, before: {} }] })
    const click = async (...squares) => { for (const q of squares) await page.locator(`[data-square="${q}"]`).click() }
    const replied = async () => {
      await page.getByText('Your move', { exact: true }).waitFor({ timeout: 20_000 })
      return page.locator('[data-square="f6"] [data-piece="bP"]').count()
    }
    await nav('Drill')
    await page.getByRole('button', { name: 'Play the line' }).click()
    await page.getByRole('button', { name: 'White', exact: true }).click()
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    for (let i = 0; i < 3; i++) {
      if (i) await page.getByRole('button', { name: 'Restart' }).click()
      await page.locator('[data-square="e2"] [data-piece]').waitFor()
      await click('e2', 'e4')
      await page.locator('.origin').getByText(/^Stockfish played/).waitFor({ timeout: 20_000 })
      check((await replied()) === 0, `a drill doesn't favor replies you saved (${i + 1} of 3)`)
    }
    await nav('Repertoire')
    // With one opening there is nothing to pick
    await page.getByRole('button', { name: 'Practice lines' }).click()
    await page.locator('[data-square="f6"] [data-piece="bP"]').waitFor()
    await replied()
    await click('b1', 'c3')
    await page.getByText('Nc3 is fine, but not in your line. Try again').waitFor()
    check(true, 'practicing the line plays them, and your answer there has to be the saved one')

    // What your games say about your lines
    const gameOf = (id, text) => {
      const moves = movesOf(text)
      const key = (fen) => fen.split(' ').slice(0, 4).join(' ')
      return {
        id, endTime: Date.now() - 86_400_000, timeClass: 'rapid', rated: true, color: 'w', userRating: 1200, opponent: id, result: 'win',
        ucis: moves.map((m) => m.from + m.to), sans: moves.map((m) => m.san), keys: [key(moves[0].before), ...moves.map((m) => key(m.after))], eco: 'C25', opening: 'Vienna Game',
      }
    }
    await restore({ ...built, games: [
      gameOf('rival1', '1. e4 e5 2. Nc3 Nc6 3. Bc4 Nf6 4. d3 Bc5'), gameOf('rival2', '1. e4 e5 2. Nc3 Nc6 3. Bc4 Bc5 4. d3 d6'),
      gameOf('rival3', '1. e4 e5 2. Nc3 Nf6 3. Nf3 Nc6 4. d4 exd4'),
    ] })
    const shot = (what) => folder && page.screenshot({ path: `${folder}/lines-data-${what}.png` })
    await page.setViewportSize({ width: 390, height: 780 })
    await nav('Games')
    await page.getByText(/^You left your line: 3\. Nf3, not f4/).waitFor()
    await shot('games')
    check((await page.getByText('They left your line: 2... Nc6, not Nf6').count()) === 2, 'games say where you or your opponent left your line')
    await page.getByText(/^You left your line/).click()
    await page.getByText('Your move', { exact: true }).waitFor()
    check(await page.locator('[data-square="f2"] [data-piece="wP"]').isVisible() && await page.locator('[data-square="f6"] [data-piece="bN"]').isVisible(), 'and opens that position')

    await page.getByRole('button', { name: 'Reset to the position' }).click()
    await page.getByRole('button', { name: 'My lines' }).first().click()
    const gaps = page.getByRole('region', { name: 'Gaps' })
    const gap = gaps.getByRole('button', { name: /^1\. e4 e5 2\. Nc3 Nc6 Vienna/ })
    check(/As White · 2 games/.test(await gap.innerText()), 'gaps list positions you reach with no move set')
    await shot('gaps')
    await gap.click()
    await page.getByText('Your move', { exact: true }).waitFor()
    for (const m of movesOf(B).slice(4)) await click(m.from, m.to)
    await page.getByRole('button', { name: 'Save line' }).click()
    await page.getByText('Line saved').waitFor()
    await page.getByRole('button', { name: 'Done' }).click()
    await page.getByRole('region', { name: 'Vienna Game as White' }).locator('li').nth(1).waitFor()
    check((await gap.count()) === 0, 'saving a line closes the gap, and joins the line it branches off')

    // Your moves come round in Review
    await nav('Drill')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByText('moves in your lines').or(page.getByText('moves you saved in your lines')).waitFor()
    await shot('review-setup')
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.getByText('Find the move you saved').waitFor()
    check(await page.locator('.origin').getByText('You set a move here').isVisible(), 'review asks for moves from your lines')
    await page.getByRole('button', { name: 'Show answer' }).click()
    await page.locator('.todo strong').waitFor()
    await shot('review')
    check(true, 'and shows the one you saved')

    // Several openings: pick one, or go through them all in turn
    await page.setViewportSize({ width: 1200, height: 860 })
    const line = (color, opening, start, sans) => ({ id: `${color}|${start}|${sans.join(' ')}`, color, opening, start, sans, createdAt: 1, before: {} })
    await restore({ ...old, entries: [], lines: [line('w', 'Vienna Game', 3, ['e4', 'e5', 'Nc3', 'Nf6', 'f4']), line('b', 'Caro-Kann Defense', 2, ['e4', 'c6', 'd4', 'd5'])] })
    await nav('Repertoire')
    await page.getByRole('button', { name: 'Practice lines' }).click()
    await page.setViewportSize({ width: 390, height: 780 })
    await shot('pick')
    await page.setViewportSize({ width: 1200, height: 860 })
    await page.getByRole('button', { name: /^Caro-Kann Defense/ }).click()
    await page.locator('[data-square="d4"] [data-piece="wP"]').waitFor()
    check(true, 'with several openings, you pick which to practice')
    await page.getByRole('button', { name: 'My lines' }).click()
    await page.setViewportSize({ width: 390, height: 780 })
    await shot('front')
    await page.setViewportSize({ width: 1200, height: 860 })
    await page.getByRole('button', { name: 'Practice lines' }).click()
    await page.getByRole('button', { name: /^All my lines/ }).click()
    const order = []
    for (let i = 0; i < 4; i++) {
      await page.getByText('Your move', { exact: true }).waitFor()
      const vienna = (await page.locator('[data-square="c3"] [data-piece="wN"]').count()) > 0
      order.push(vienna ? 'v' : 'c')
      await page.waitForTimeout(400)
      await click(...(vienna ? ['f2', 'f4'] : ['d7', 'd5']))
      await page.getByText('Line finished').waitFor()
      await page.getByRole('button', { name: 'Next line' }).click()
      await page.getByText('Line finished').waitFor({ state: 'detached' })
    }
    check(/^(vcvc|cvcv)$/.test(order.join('')), `or go through them all in turn (${order.join('')})`)

    // Pinning: from far down the list, without losing your place
    await page.setViewportSize({ width: 390, height: 780 })
    await page.getByRole('navigation').getByRole('button', { name: 'Repertoire' }).click()
    await page.getByRole('button', { name: 'Add lines' }).click()
    const tile = page.getByRole('button', { name: /^Bird Opening/ })
    await tile.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    const neighbor = page.getByRole('button', { name: /^Yusupov-Rubinstein System/ })
    const height = async () => (await neighbor.boundingBox()).y
    const stood = await height()
    await page.getByRole('button', { name: 'Pin Bird Opening' }).click()
    await page.getByRole('heading', { name: 'Pinned' }).waitFor({ state: 'attached' })
    check(Math.abs((await height()) - stood) < 3, `pinning keeps your place in the list (${Math.round((await height()) - stood)})`)
    await page.getByRole('button', { name: 'Pin Vienna Game' }).click()
    await page.evaluate(() => scrollTo(0, 0))
    check((await page.locator('.opening-tile strong').allInnerTexts()).slice(0, 2).join() === 'Bird Opening,Vienna Game', 'pinned openings are first when adding lines')
    await shot('pinned')
    await page.getByLabel('Find an opening').fill('caro advance')
    await page.getByRole('button', { name: 'Pin Caro-Kann Defense: Advance Variation', exact: true }).click()
    await page.getByRole('button', { name: 'My lines' }).click()
    check((await page.locator('section[aria-label$=" as White"], section[aria-label$=" as Black"]').evaluateAll((all) => all.map((x) => x.getAttribute('aria-label')))).join() === 'Bird Opening as White,Vienna Game as White,Caro-Kann Defense: Advance Variation as White,Caro-Kann Defense as Black', 'and on the repertoire page, even with no lines yet')
    await shot('pinned-front')
    await page.getByRole('button', { name: 'Unpin Bird Opening' }).click()
    await page.getByRole('region', { name: 'Bird Opening as White' }).waitFor({ state: 'detached' })
    await page.reload()
    await page.getByRole('navigation').getByRole('button', { name: 'Repertoire' }).click()
    await page.getByRole('button', { name: 'Unpin Vienna Game' }).waitFor()
    check((await page.getByRole('region', { name: 'Bird Opening as White' }).count()) === 0, 'pins are kept, and can be taken away')

    // Two lines with different moves in one position: either is right
    const two = [['e4', 'e5', 'Nc3', 'Nf6', 'f4'], ['e4', 'e5', 'Nc3', 'Nf6', 'g3']].map((sans) => ({ id: `w|4|${sans.join(' ')}`, color: 'w', opening: 'Vienna Game', start: 4, sans, createdAt: 1, before: {} }))
    await page.setViewportSize({ width: 1200, height: 860 })
    await restore({ ...old, entries: [{ ...entry(keyAfter(4), 'f2f4', 'f4', 'manual'), history: [] }], lines: two })
    await nav('Drill')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.getByText('Find the move you saved').waitFor()
    await click('g2', 'g3')
    await page.getByText('Correct', { exact: true }).waitFor()
    check(await page.locator('.origin').getByText('You set g3').isVisible(), 'review takes any of the moves you saved in a position')

    // A line saved from a drill can set the moves that led there
    await page.setViewportSize({ width: 1200, height: 860 })
    const black = ['e4', 'c6', 'd4', 'd5']
    await restore({ ...old, entries: [], lines: [{ id: `b|2|${black.join(' ')}`, color: 'b', opening: 'Caro-Kann Defense', start: 2, sans: black, createdAt: 1, before: {} }] })
    await nav('Drill')
    await page.getByRole('button', { name: 'Play the line' }).click()
    await page.getByRole('button', { name: 'White', exact: true }).click()
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.locator('[data-square="e2"] [data-piece]').waitFor()
    await click('e2', 'e4')
    await page.locator('.origin').getByText(/^Stockfish played/).waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Save from here' }).click()
    check((await page.getByRole('switch', { name: 'Set the moves before this too' }).count()) === 0, 'the choice to set earlier moves waits until there is a line to save')
    for (let i = 0; i < 9; i++) {
      await page.locator('.popular tr.best .link').first().click()
      await page.waitForFunction((n) => document.querySelectorAll('.line-moves button').length === n, i + 1)
      if (i < 8) await page.locator('.popular tr.best .link').first().waitFor()
    }
    await page.getByRole('switch', { name: 'Set the moves before this too' }).click()
    await page.setViewportSize({ width: 390, height: 780 })
    await shot('include')
    await page.setViewportSize({ width: 1200, height: 860 })
    await page.getByRole('button', { name: 'Save line' }).click()
    await page.getByText('Line saved').waitFor()
    await page.getByRole('button', { name: 'Done' }).click()
    const whole = await save()
    check(whole.entries.length === 6 && whole.entries.some((e) => e.san === 'e4') && whole.lines.find((l) => l.color === 'w').start === 0, 'saving from a drill can set the moves before it too')
    await context.close()
  } catch (e) {
    console.error('data', String(e), '\nOn screen:\n' + (await page.locator('main').innerText().catch(() => '')).slice(0, 700))
    process.exitCode = 1
  }
}

/** What people play, next to Stockfish, when it is your turn in the builder. */
async function people() {
  const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(String(e)))
  const check = (ok, what) => {
    if (!ok) throw new Error('FAILED: ' + what)
    console.log('ok  people: ' + what)
  }
  const shot = (what) => folder && page.screenshot({ path: `${folder}/lines-people-${what}.png`, fullPage: true })
  const nav = (n) => page.getByRole('navigation').getByRole('button', { name: n, exact: true }).tap()
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  const asked = { bare: 0, near: 0, strong: 0, masters: 0 }
  let down = false
  let slow = false
  let few = false
  const times = []
  try {
    await page.route('https://api.chess.com/**', (r) => r.abort())
    await page.route('https://explorer.lichess.org/**', (r) => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers })
      if (!r.request().headers().authorization) return asked.bare++, r.fulfill({ status: 401, headers })
      times.push(Date.now())
      if (slow) return r.fulfill({ status: 429, headers })
      if (down) return r.fulfill({ status: 500, headers })
      const url = new URL(r.request().url())
      const masters = url.pathname === '/masters'
      if (few) return r.fulfill({ headers, json: { moves: [['Nf6', 30, 10, 20], ['Bc5', 20, 5, 15]].map(([san, white, draws, black]) => (masters ? { san, white: 1, draws: 1, black: 0 } : { san, white, draws, black })) } })
      asked[masters ? 'masters' : url.searchParams.get('ratings') === '2000,2200' ? 'strong' : 'near']++
      // After 1. e4 e5 2. Nc3 Nc6
      const there = url.searchParams.get('fen').startsWith('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/2N5/')
      const list = masters ? [['f4', 300, 250, 250], ['Bc4', 200, 250, 150], ['g3', 150, 200, 100], ['Nf3', 9, 7, 5]]
        : [['Bc4', 4200, 300, 3500], ['f4', 3600, 200, 2700], ['Nf3', 2500, 200, 2500], ['d4', 900, 50, 950], ['a3', 9, 0, 6]]
      // After 2. Nc3, with Black to move
      const replies = url.searchParams.get('fen').startsWith('rnbqkbnr/pppp1ppp/8/4p3/4P3/2N5/')
      if (replies) return r.fulfill({ headers, json: { moves: [['Nf6', 600, 500, 400], ['Nc6', 200, 150, 100]].map(([san, white, draws, black]) => ({ san, white, draws, black })) } })
      return r.fulfill({ headers, json: { moves: there ? list.map(([san, white, draws, black]) => ({ san, white, draws, black })) : [] } })
    })
    await page.goto(server.resolvedUrls.local[0])
    const open = async () => {
      await nav('Repertoire')
      await page.getByRole('button', { name: 'Add lines' }).tap()
      await page.getByRole('button', { name: /^Vienna Game/ }).tap()
      for (const q of ['b8', 'c6']) await page.locator(`[data-square="${q}"]`).tap()
      await page.getByRole('table', { name: 'Your options' }).waitFor()
    }
    const row = (san) => page.locator('.popular tr', { has: page.getByRole('button', { name: san, exact: true }) })
    await open()
    await page.getByText('connect Lichess in Settings').waitFor()
    await page.locator('.popular tr.best').getByText('Best', { exact: true }).waitFor({ timeout: 20_000 })
    check(asked.bare <= 1 && (await page.getByText('rejected').count()) === 0, 'without a token it rates moves, and says how to see more')
    await shot('bare')

    await nav('Home')
    await page.getByRole('button', { name: 'Settings' }).tap()
    await page.getByText('Set up', { exact: true }).tap()
    await page.getByLabel('Lichess token').fill('secret')
    down = true
    await page.getByRole('button', { name: 'Save token' }).tap()
    await open()
    await page.getByText('Lichess answered with an error (500)').waitFor()
    down = false
    await page.getByRole('button', { name: 'Try again' }).tap()
    await page.getByRole('columnheader', { name: 'Masters' }).waitFor()
    check(await page.getByRole('columnheader', { name: 'Strong' }).isVisible(), 'after an error, trying again shows both groups')
    await row('Bc4').getByText('Good pick').waitFor({ timeout: 20_000 })
    await row('f4').getByText(/Risky but works|Good pick/).waitFor({ timeout: 20_000 })
    const text = (await row('f4').innerText()).replace(/\s+/g, ' ')
    check(/Strong players: 30% play it, 6500 games. Won 55%/.test(text) && /Masters: 43% play it, 800 games. Won 38%, drew 31%, lost 31%/.test(text), 'shows how often each group plays a move and wins: ' + text)
    await page.waitForFunction(() => [...document.querySelectorAll('.cost')].every((c) => !c.innerText.includes('…')), null, { timeout: 30_000 })
    check((await row('d4').getByText('Good pick').count()) === 0 && (await row('a3').count()) === 0, 'a move that does worse is no good pick, and flukes are left out')
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'it fits a phone')
    const usual = page.viewportSize()
    await page.setViewportSize({ width: 320, height: 568 })
    if (folder) await page.screenshot({ path: `${folder}/lines-people-small.png` })
    check(await page.evaluate(() => { const t = document.querySelector('.popular table'); return document.documentElement.scrollWidth <= innerWidth && t.getBoundingClientRect().right <= t.closest('.panel').getBoundingClientRect().right - 8 }), 'even a small one')
    await page.setViewportSize(usual)
    await page.evaluate(() => scrollTo(0, 0))
    const lowest = await page.evaluate(() => {
      const bar = document.querySelector('.top').getBoundingClientRect().top
      return [...document.querySelectorAll('.popular tbody tr')].filter((r) => r.getBoundingClientRect().bottom <= bar).length
    })
    check(lowest >= 3, `${lowest} moves are in view without scrolling in a browser`)
    await page.setViewportSize({ width: 390, height: 797 })
    check(await page.evaluate(() => [...document.querySelectorAll('.popular tbody tr')].every((r) => r.getBoundingClientRect().bottom <= document.querySelector('.top').getBoundingClientRect().top)), 'and all of them in the installed app')
    if (folder) await page.screenshot({ path: `${folder}/lines-people-fits.png` })
    await page.setViewportSize(usual)
    check(/won 43% of 21/.test(await row('Nf3').innerText()) && (await page.getByText('few games').count()) === 0, 'a move with few games keeps its win rate, with the count')
    await page.getByText('What this means').tap()
    await shot('both')

    await page.getByRole('switch', { name: 'Stockfish' }).tap()
    check((await page.getByRole('columnheader', { name: 'Stockfish' }).count()) === 0 && (await page.getByText('Good pick', { exact: true }).count()) <= 1 && await row('f4').isVisible(), 'with Stockfish off, what people play stays')
    await page.getByRole('switch', { name: 'Stockfish' }).tap()
    await row('f4').getByRole('button').tap()
    await page.locator('[data-square="f4"] [data-piece="wP"]').waitFor()
    check(true, 'tapping a move plays it')
    // Lookups take turns, so this one comes a little later
    for (let i = 0; i < 40 && !asked.near; i++) await page.waitForTimeout(200)
    check(asked.strong > 0 && asked.near > 0, 'your moves are compared with strong players, and the chance of a reply still with players like yours')
    await nav('Repertoire')
    await page.getByRole('button', { name: 'Add lines' }).tap()
    await page.getByRole('button', { name: /^Vienna Game/ }).tap()
    await page.getByRole('columnheader', { name: 'Masters' }).waitFor()
    await page.locator('.popular tr.best').waitFor()
    check((await page.locator('.popular th').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()).join() === 'Reply,Stockfish,Chance 1.9k games,Strong 1.9k games,Masters 1.9k games' && /77%.*77%/s.test(await row('Nf6').innerText()), "the opponent's turn shows what strong players and masters reply too, and out of how many games")
    await shot('replies')
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 664 })
      check(await page.evaluate(() => { const t = document.querySelector('.popular table'); return document.documentElement.scrollWidth <= innerWidth && t.getBoundingClientRect().right <= t.closest('.panel').getBoundingClientRect().right - 8 }), `and it fits ${width} pixels`)
      if (folder) await page.screenshot({ path: `${folder}/lines-people-replies-${width}.png` })
    }
    await page.setViewportSize({ width: 390, height: 664 })
    await page.locator('.popular .link', { hasText: 'Nc6' }).tap()
    await row('Bc4').waitFor()
    // A connection that fails comes back by itself, for every column
    down = true
    const nears = asked.near
    await page.locator('.popular .link', { hasText: 'a3' }).or(page.locator('.popular tr.best .link')).first().tap()
    await page.getByText('Lichess answered with an error').waitFor()
    down = false
    await page.getByText('Lichess answered with an error').waitFor({ state: 'detached', timeout: 20_000 })
    for (let i = 0; i < 40 && asked.near === nears; i++) await page.waitForTimeout(200)
    check(asked.near > nears, 'a failed lookup is made again by itself, the chances too')
    const before = asked.strong + asked.masters
    await page.getByRole('button', { name: 'Back', exact: true }).tap()
    await row('f4').waitFor()
    await page.waitForTimeout(700)
    check(asked.strong + asked.masters === before, 'and going back uses what was already looked up')
    const gaps = times.slice(1).map((x, i) => x - times[i])
    check(Math.min(...gaps) >= 200, `it rests between questions to Lichess (${Math.min(...gaps)} ms at least)`)
    // A handful of games is marked as such
    few = true
    await page.locator('.popular tr', { has: page.getByRole('button', { name: 'Bc4', exact: true }) }).getByRole('button').tap()
    await page.locator('th.thin', { hasText: /Masters\s*4 games/ }).waitFor()
    check((await page.locator('td.thin').count()) > 0 && (await page.getByText('Only 4 master games got here').count()) === 1, 'figures from a few games are faded, and the count stands out')
    await shot('few')
    few = false
    await page.getByRole('button', { name: 'Back', exact: true }).tap()
    await row('d4').waitFor()
    // Told to slow down, it stops asking and says so
    slow = true
    await page.locator('.popular tr', { has: page.getByRole('button', { name: 'd4', exact: true }) }).getByRole('button').tap()
    await page.getByText('limits how fast we can ask').waitFor()
    const so = times.length
    await page.locator('.popular tr.best .link').tap()
    await page.waitForTimeout(2500)
    check(times.length === so && (await page.getByRole('button', { name: 'Try again' }).count()) === 0, 'told to slow down, it waits instead of asking on')
    check(!problems.length, 'no errors ' + problems.join(' | '))
  } catch (e) {
    await shot('failed')
    console.error('people', String(e), problems, asked, '\nOn screen:\n' + (await page.locator('main').innerText().catch(() => '')).replace(/\n([a-h]|\d)(?=\n)/g, '').slice(0, 1200))
    process.exitCode = 1
  }
  await context.close()
}

/** A fine move is right in a drill, unless you set another. */
async function sound() {
  const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(String(e)))
  const check = (ok, what) => {
    if (!ok) throw new Error('FAILED: ' + what)
    console.log('ok  sound: ' + what)
  }
  const game = (id, moves, kind, loss) => {
    const all = movesOf(moves)
    const keys = [new Chess().fen(), ...all.map((m) => m.after)].map((f) => f.split(' ').slice(0, 4).join(' '))
    const sans = all.map((m) => m.san), ucis = all.map((m) => m.from + m.to)
    return { id, url: '', endTime: Date.now() - 86_400_000, timeClass: 'rapid', rated: true, color: 'w', opponent: id, userRating: 1200, opponentRating: 1200, result: 'win', opening: "King's Pawn Game", keys, sans, ucis,
      analysis: { sig: '5/6/12/18', mistake: { ply: 2, key: keys[2], uci: ucis[2], san: sans[2], loss, kind, punish: [sans[2]] } } }
  }
  const bad = game('bad', 'e4 e5 Ke2 Nc6', 'mistake', 12)
  const slip = game('slip', 'e4 e5 Nc3 Nf6 Bc4 Nc6', 'drift', 2)
  const key = bad.keys[2]
  const entry = (source) => ({ id: `w|${key}`, color: 'w', key, uci: 'g1f3', san: 'Nf3', source, accepted: [], line: ['Nf3'], card: { stage: 0, due: 5, passes: 0, fails: 0 }, history: [], createdAt: 1 })
  const line = { id: 'x', color: 'w', opening: 'Vienna Game', start: 3, sans: movesOf(A).map((m) => m.san), createdAt: 1, before: {} }
  const nav = (n) => page.getByRole('navigation').getByRole('button', { name: n, exact: true }).tap()
  const ask = async (data) => {
    await nav('Home')
    await page.getByRole('button', { name: 'Settings' }).tap()
    await page.locator('input[accept="application/json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'opening-trainer', version: 1, settings: { version: 3 }, ...data })) })
    await page.getByRole('button', { name: 'Replace' }).or(page.getByText('Backup restored')).first().waitFor()
    if (await page.getByRole('button', { name: 'Replace' }).count()) await page.getByRole('button', { name: 'Replace' }).tap()
    await page.getByText('Backup restored').waitFor()
    await nav('Drill')
    const back = page.getByRole('button', { name: 'Drills', exact: true })
    if (await back.count()) await back.tap()
    await page.getByRole('button', { name: 'Review', exact: true }).tap()
    await page.getByRole('button', { name: /^(Start|Practice more)$/ }).tap()
    await page.getByText('Find a better move').waitFor()
    for (const q of ['b1', 'c3']) await page.locator(`[data-square="${q}"]`).tap()
  }
  const shot = (name) => folder && page.screenshot({ path: `${folder}/lines-sound-${name}.png` })
  try {
    await page.route('https://api.chess.com/**', (r) => r.abort())
    await page.route('https://explorer.lichess**', (r) => r.abort())
    await page.goto(server.resolvedUrls.local[0])
    // Nc3 was blamed for small slips in one game, and the usual answer is Nf3
    await ask({ games: [bad, slip], entries: [entry('played')], lines: [] })
    await page.getByText('Correct', { exact: true }).waitFor()
    check((await page.getByText('Nc3 is a good move too').count()) === 1, 'a good move counts as right, though another is usual')
    await shot('fine')
    await nav('Recap')
    await page.getByRole('button', { name: 'All mistakes' }).tap()
    await page.getByText('Ke2').first().waitFor()
    check((await page.getByText('Nc3').count()) === 0, 'and is no longer listed as a mistake')
    // The same for what an older version left on this device: the app checks that game again when it opens
    const stored = () => page.evaluate(() => new Promise((done) => { const r = indexedDB.open('opening-trainer'); r.onsuccess = () => { const q = r.result.transaction('games').objectStore('games').get('slip'); q.onsuccess = () => { r.result.close(); done(q.result.analysis ?? null) } } }))
    await page.evaluate((g) => new Promise((done) => { const r = indexedDB.open('opening-trainer'); r.onsuccess = () => { const t = r.result.transaction('games', 'readwrite'); t.objectStore('games').put(g); t.oncomplete = () => { r.result.close(); done() } } }), slip)
    await page.reload()
    await page.getByRole('navigation').waitFor()
    let now = null
    for (let i = 0; i < 100 && !now; i++) { await page.waitForTimeout(200); now = await stored() }
    check(now && now.mistake === null, 'a game blamed for small slips is checked again when the app opens, and comes out clean')
    await ask({ games: [bad], entries: [entry('manual')], lines: [] })
    await page.getByText('Nc3 is fine too, but not the move you set').waitFor()
    check((await page.getByText('Correct', { exact: true }).count()) === 0, 'where you set a move, only that one is right')
    await ask({ games: [bad], entries: [entry('manual')], lines: [line] })
    await page.getByText('Correct', { exact: true }).waitFor()
    check((await page.getByText('Nc3 opens a line of yours').count()) === 1, 'or one that opens a line you saved')
    check(!problems.length, 'no errors ' + problems.join(' | '))
  } catch (e) {
    await shot('failed')
    console.error('sound', String(e), problems, '\nOn screen:\n' + (await page.locator('main').innerText().catch(() => '')).slice(0, 900))
    process.exitCode = 1
  }
  await context.close()
}

/** Your own games, played again until each has gone right once. */
async function recap() {
  const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(String(e)))
  const check = (ok, what) => {
    if (!ok) throw new Error('FAILED: ' + what)
    console.log('ok  recap: ' + what)
  }
  const game = (id, days, moves, ply) => {
    const all = movesOf(moves)
    const keys = [new Chess().fen(), ...all.map((m) => m.after)].map((f) => f.split(' ').slice(0, 4).join(' '))
    const sans = all.map((m) => m.san), ucis = all.map((m) => m.from + m.to)
    return { id, endTime: Date.now() - days * 86_400_000, timeClass: 'rapid', rated: true, color: 'w', opponent: id, userRating: 1215, result: 'loss', eco: '', opening: "King's Pawn Game", keys, sans, ucis,
      analysis: { sig: '5/6/12/18', mistake: ply === undefined ? null : { ply, key: keys[ply], uci: ucis[ply], san: sans[ply], loss: 12, kind: 'mistake', punish: sans.slice(ply) } } }
  }
  const games = [game('anna', 1, 'e4 e5 Nf3 Nc6 Ke2 Nf6', 4), game('bert', 2, 'e4 e5 Nf3 Nc6 Ke2 d6', 4), game('carl', 3, 'e4 c5 Ke2 Nc6', 2), game('dora', 4, 'e4 e5 Nf3 Nc6 Bc4 Nf6')]
  const entry = (key, uci, line) => ({ id: `w|${key}`, color: 'w', key, uci, san: line[0], source: 'popular', accepted: [], line, card: { stage: 0, due: 5, passes: 0, fails: 0 }, history: [], createdAt: 1 })
  const entries = [entry(games[0].keys[4], 'f1b5', ['Bb5', 'a6', 'Ba4']), entry(games[2].keys[2], 'g1f3', ['Nf3', 'd6', 'd4'])]
  const nav = (n) => page.getByRole('navigation').getByRole('button', { name: n, exact: true }).tap()
  const move = async (from, to) => { for (const q of [from, to]) await page.locator(`[data-square="${q}"]`).tap() }
  const at = (q, piece) => page.locator(`[data-square="${q}"] [data-piece="${piece}"]`).waitFor()
  const shot = (name) => folder && page.screenshot({ path: `${folder}/lines-recap-${name}.png` })
  const button = (name) => page.getByRole('button', { name, exact: true })
  try {
    await page.route('https://api.chess.com/**', (r) => r.abort())
    await page.route('https://explorer.lichess**', (r) => r.abort())
    await page.goto(server.resolvedUrls.local[0])
    await button('Settings').tap()
    await page.locator('input[accept="application/json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'opening-trainer', version: 1, settings: { version: 3 }, games, entries, lines: [] })) })
    await page.getByText('Backup restored').waitFor()
    await nav('Recap')
    await page.getByText('2 games to play through').waitFor()
    const listed = await page.locator('.recap button').allInnerTexts()
    check(listed.length === 2 && /anna and 1 more like it/.test(listed[0]) && /carl/.test(listed[1]), 'lists games with a mistake, newest first, and the same one once')
    await shot('list')
    await button('Start').tap()
    await move('e2', 'e4')
    await at('e5', 'bP')
    check(true, 'the opponent plays what they played')
    // Another good move is right, and the game goes on as it went
    await move('b1', 'c3')
    await page.getByText('Nc3 is right too. In this game you played Nf3.').waitFor()
    await at('c6', 'bN')
    await shot('play')
    await move('e1', 'e2')
    await page.getByText('The right move is Bb5').waitFor()
    await page.locator('.reason:not(:has(.muted))').waitFor()
    check((await page.locator('.line-moves').innerText()).replace(/\s+/g, ' ').includes('3. Bb5 a6 4. Ba4'), 'getting it wrong shows the correct line')
    await shot('wrong')
    await button('Show the line').tap()
    await at('a4', 'wB')
    check(true, 'and plays it on the board')
    await button('Next').tap()
    // The missed one waits at the back
    await page.getByText('vs carl').first().waitFor()
    await button('Skip to my mistake').tap()
    await at('c5', 'bP')
    await move('g1', 'f3')
    await page.getByText('Correct', { exact: true }).waitFor()
    await page.getByText('This game is off your list').waitFor()
    await shot('right')
    await button('Next').tap()
    await page.getByText('vs anna').first().waitFor()
    check(true, 'the one you missed comes round again')
    // Leaving keeps what is done
    await page.goBack()
    await page.getByText('1 game to play through').waitFor()
    await page.reload()
    await nav('Recap')
    await page.getByText('1 game to play through').waitFor()
    check((await page.locator('.recap button').count()) === 1 && (await page.getByText('1 game done').count()) === 1, 'a game you got right stays off the list, after a reload too')
    await shot('list-done')
    await button('Start').tap()
    await button('Show answer').tap()
    await page.getByText('The right move is e4').waitFor()
    check((await page.locator('.line-moves').innerText()).replace(/\s+/g, ' ').includes('1. e4 e5 2. Nf3 Nc6 3. Bb5'), 'the correct line from the start runs on to the right move')
    await button('Next').tap()
    await button('Skip to my mistake').tap()
    await move('f1', 'b5')
    await page.getByText('All 2 games like this are off your list').waitFor()
    await button('Finish').tap()
    await page.getByRole('heading', { name: 'All caught up' }).waitFor()
    await shot('over')
    await button('Done').tap()
    await page.getByText('3 games done').waitFor()
    check((await page.locator('.recap button').count()) === 0, 'and the list empties')
    await nav('Drill')
    await button('Play the line').tap()
    await page.getByText('Your rating: 1215').waitFor()
    await shot('setup')
    await page.getByRole('group', { name: 'Opponents' }).scrollIntoViewIfNeeded()
    await shot('rating')
    check((await page.getByText('1400–1800 on Lichess').count()) === 1, 'the drill options show your rating and who opponents play like')
    await page.setViewportSize({ width: 320, height: 568 })
    for (const t of ['Drill', 'Recap', 'Home']) {
      await nav(t)
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${t} fits a small phone`)
    }
    check(!problems.length, 'no errors ' + problems.join(' | '))
  } catch (e) {
    await shot('failed')
    console.error('recap', String(e).slice(0, 600), problems, '\nOn screen:\n' + (await page.locator('main').innerText().catch(() => '')).replace(/\n([a-h]|\d)(?=\n)/g, '').slice(0, 900))
    process.exitCode = 1
  }
  await context.close()
}

if (process.env.ONLY === 'recap') await recap()
else if (process.env.ONLY === 'sound') await sound()
else if (process.env.ONLY !== 'people') await Promise.all([keeps(), sound(), run('phone', { ...devices['iPhone 13'] }), run('wide', { viewport: { width: 1200, height: 860 } })])
if (!process.env.ONLY) await recap()
if (!process.env.ONLY || process.env.ONLY === 'people') await people()
await browser.close()
await server.close()
