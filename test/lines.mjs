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
    await button('Build my lines').click()
    await shot('empty')
    await button('Choose an opening').click()
    await button(/^Italian Game/).waitFor()
    await shot('choose')
    await page.getByLabel('Find an opening').fill('karo cann')
    check((await page.locator('.openings-list strong').first().innerText()) === 'Caro-Kann Defense', 'finds an opening however it is spelled')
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
    check(await page.getByText('Not castled yet · 2 pieces still at home').isVisible(), 'and says how far your development is')
    const save = await button('Save line').boundingBox()
    if (setup.hasTouch) check(save.y + save.height < (await page.locator('.top').boundingBox()).y, 'Save is in reach without scrolling')
    await shot('finished')
    check((await entries()).length === 0, 'nothing is set before you save')
    await button('Save line').click()
    await page.getByText('Line saved').waitFor()
    check((await entries()).join() === 'w Nf3 manual,w d4 manual,w f4 manual,w fxe5 manual', `only your moves after the opening are set: ${await entries()}`)

    await button('Add another').click()
    await square('f6').locator('[data-piece]').waitFor({ state: 'detached' })
    check(await page.getByText('Already in your lines: Nf6').isVisible(), 'shows which replies you have already covered')
    await shot('building')
    // Stockfish watches as you build, and a wrong move can be taken back
    await play(a[3])
    await page.locator('.live-lines li').nth(2).waitFor()
    const was = Number(/Depth (\d+)/.exec(await page.locator('.panel').innerText())?.[1])
    await page.waitForFunction((n) => Number(/Depth (\d+)/.exec(document.querySelector('.panel').innerText)?.[1]) > n, was)
    check(true, `live analysis keeps going deeper than ${was}`)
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
    check((await page.locator('.live-lines, .squares path[marker-end]').count()) === 0, 'live analysis can be turned off')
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
    await page.getByText('Starting position').waitFor()
    await button('My lines').click()
    await group.getByRole('button', { name: 'Add a line' }).click()
    await button('My lines').click()
    await group.waitFor()
    await button('Repertoire').first().waitFor()
    check(true, 'tapping the Repertoire tab leaves the builder, and going back still works after')

    // Kept after a reload, and in backups
    await page.reload()
    await page.getByRole('navigation').getByRole('button', { name: 'Repertoire' }).click()
    await button('My lines').click()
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
    await button('My lines').click()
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
    await button('Choose an opening').click()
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
    await page.goBack()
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
    await page.locator('.live-lines li').first().waitFor()
    check((await page.locator('[data-square="e4"] [data-piece="wP"]').count()) === 1 && (await sign.count()) === 0, 'the builder opens at the same position')
    for (let i = 0; i < 9; i++) {
      await page.locator('.live-lines .link').first().click()
      await page.waitForFunction((n) => document.querySelectorAll('.line-moves button').length === n, i + 1)
      if (i < 8) await page.locator('.live-lines .link').first().waitFor()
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
    await page.getByRole('button', { name: 'Build my lines' }).click()
    await page.getByRole('button', { name: 'Choose an opening' }).click()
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
    await page.getByRole('button', { name: 'My lines' }).first().click()
    await page.getByRole('button', { name: /^Remove/ }).click()
    await page.getByText('Line removed').waitFor()
    await page.waitForTimeout(400)
    check(sorted(await save()) === sorted(start), 'removing it puts back exactly what you had')

    await restore(built)
    await nav('Repertoire')
    await page.getByRole('button', { name: 'My lines' }).first().click()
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
    await page.getByRole('button', { name: 'My lines' }).first().click()
    await page.getByRole('button', { name: 'Practice' }).click()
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
    await page.getByRole('switch', { name: 'Set the moves before this too' }).click()
    for (let i = 0; i < 9; i++) {
      await page.locator('.live-lines .link').first().click()
      await page.waitForFunction((n) => document.querySelectorAll('.line-moves button').length === n, i + 1)
      if (i < 8) await page.locator('.live-lines .link').first().waitFor()
    }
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

await Promise.all([keeps(), run('phone', { ...devices['iPhone 13'] }), run('wide', { viewport: { width: 1200, height: 860 } })])
await browser.close()
await server.close()
