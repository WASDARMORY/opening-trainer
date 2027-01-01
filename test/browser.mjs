// End-to-end check in a real browser, with Chess.com and Lichess replaced by fixtures.
// Usage: npm run build && node test/browser.mjs <desktop|phone> [screenshot folder]
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { Chess } from 'chess.js'
import { preview } from 'vite'

const { chromium, devices } = createRequire(import.meta.url)('playwright')
const [, , device = 'desktop', shots] = process.argv
const phone = device === 'phone'

const now = new Date()
const month = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`
let n = 0
const api = (moves, color, rules = 'chess') => {
  n++
  const me = color === 'w'
  const result = n % 3 ? '1-0' : '0-1'
  return {
    url: `https://www.chess.com/game/live/${n}`, rules, rated: true, time_class: 'rapid',
    end_time: Math.floor(now / 1000) - n * 40_000,
    pgn: `[Event "Live Chess"]\n[White "${me ? 'Tester' : `rival${n}`}"]\n[Black "${me ? `rival${n}` : 'Tester'}"]\n` +
      `[Result "${result}"]\n[WhiteElo "1250"]\n[BlackElo "1240"]\n[TimeControl "600"]\n\n${moves} ${result}\n`,
  }
}
const times = (k, f) => Array.from({ length: k }, f)
const games = [
  ...times(4, () => api('1. e4 {[%clk 0:10:00]} 1... e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. Nxf7 Kxf7 7. Qf3+ Ke6', 'b')),
  api('1. e4 e5 2. Nf3 f6 3. Nxe5 fxe5 4. Qh5+ Ke7', 'b'),
  ...times(4, () => api('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O a6', 'w')),
  ...times(2, () => api('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Qxd4 Nc6 5. Qd1 Nf6 6. Bg5 Ne4 7. Bxd8', 'w')),
  api('1. e4 c6 2. d4 d5 3. e5 Bf5 4. g4 Be4 5. f3 Bg6 6. e6 fxe6', 'w'),
  api('1. e4 e5', 'w', 'chess960'),
]

function check(ok, what) {
  if (!ok) throw new Error('FAILED: ' + what)
  console.log('ok  ' + what)
}

const server = await preview({ preview: { port: phone ? 4181 : 4180, strictPort: true }, logLevel: 'error' })
const browser = await chromium.launch()
const problems = []
let page
try {
  // The service worker would hide requests from the stand-ins below; it gets its own check at the end.
  const setup = phone ? devices['iPhone 13'] : { viewport: { width: 1240, height: 900 }, deviceScaleFactor: 2 }
  const context = await browser.newContext({ ...setup, serviceWorkers: 'block' })
  page = await context.newPage()
  page.setDefaultTimeout(12_000)
  page.on('pageerror', (e) => problems.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  const asked = { lichess: 0, masters: 0 }
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  await page.route('https://api.chess.com/**', (r) => {
    const url = r.request().url()
    if (url.includes('/nobody/')) return r.fulfill({ status: 404, headers, json: {} })
    if (url.includes('/other/') && !url.endsWith('/archives')) return r.fulfill({ headers, json: { games: [{ ...api('1. d4 d5', 'w'), pgn: '[White "Other"]\n[Black "x"]\n[Result "1-0"]\n[TimeControl "600"]\n\n1. d4 d5 1-0\n' }] } })
    if (url.endsWith('/archives')) return r.fulfill({ headers, json: { archives: [`https://api.chess.com/pub/player/tester/games/${month}`] } })
    return r.fulfill({ headers, json: { games } })
  })
  await page.route('https://explorer.lichess.org/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers })
    if (new URL(r.request().url()).pathname === '/masters') return asked.masters++, r.fulfill({ headers, json: { moves: [] } })
    if (r.request().headers().authorization !== 'Bearer secret') return r.fulfill({ status: 401, headers })
    asked.lichess++
    const fen = new URL(r.request().url()).searchParams.get('fen')
    const first = fen.startsWith('rnbqkbnr/pppppppp/8/8/4P3')
    const moves = first ? [['e5', 40], ['c5', 35], ['e6', 25]].map(([san, k]) => ({ san, white: k, draws: 0, black: 0 })) : []
    return r.fulfill({ headers, json: { moves } })
  })
  const shot = (name) => shots && page.screenshot({ path: `${shots}/${device}-${name}.png` })
  const tab = async (name) => {
    const bar = page.getByRole('navigation')
    if (name !== 'Settings') return bar.getByRole('button', { name }).click()
    if (phone) await bar.getByRole('button', { name: 'Home' }).click()
    await page.getByRole('button', { name: 'Settings' }).click()
  }
  const browse = async () => {
    await tab('Repertoire')
    await page.getByRole('button', { name: 'Browse moves on the board' }).click()
  }
  const square = (s) => page.locator(`[data-square="${s}"]`)
  const move = async (from, to) => { for (const s of [from, to]) await (phone ? square(s).tap() : square(s).click()) }

  /** Moves that led to the position, from the details under the board. */
  const lead = () => page.evaluate(() => [...document.querySelectorAll('.more p')].map((p) => p.textContent).find((t) => t.startsWith('1. ')) ?? '')
  /** Plays the move the app asks for after a mistake. */
  const solve = async () => {
    const chess = new Chess()
    const text = await lead()
    if (text) chess.loadPgn(text)
    const san = await page.locator('.todo strong').innerText()
    const m = chess.move(san)
    await move(m.from, m.to)
    return `${text} ${san}`
  }
  /** The switch for an opening in the options. */
  const as = (color, name, on = page) => on.getByRole('group', { name: `As ${color}` }).getByRole('switch', { name })
  /** Drills open on their options, and run once you press Start. */
  const begin = () => page.getByRole('button', { name: 'Start', exact: true }).click()
  const toSetup = () => page.getByRole('button', { name: 'Drills', exact: true }).click()
  const options = async (change) => {
    await page.getByRole('button', { name: 'Drill options' }).click()
    await page.getByText('More options').click()
    await change()
    await page.getByRole('button', { name: 'Close' }).click()
  }
  /** A finger never lands perfectly still. */
  const wobblyTap = async (s) => {
    const box = await square(s).boundingBox()
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    const cdp = await context.newCDPSession(page)
    const send = (type, dx) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y: y + dx }] })
    await send('touchStart', 0)
    await send('touchMove', 2)
    await send('touchMove', 4)
    await send('touchEnd')
  }
  const marks = (s) => square(s).evaluate((e) => [e, ...e.querySelectorAll('*')].map((x) => x.getAttribute('style') ?? '').join(' '))

  // Import and analysis
  await page.goto(server.resolvedUrls.local[0])
  await page.getByRole('heading', { name: 'Opening Trainer', level: 2 }).waitFor()
  check((await page.locator('.home .tile-button').count()) === 0, 'a first visit asks for games, with nothing else in the way')
  for (const t of ['Drill', 'Mistakes', 'Progress']) {
    await tab(t)
    await page.getByRole('button', { name: 'Import games' }).click()
    await page.getByLabel('Chess.com username').waitFor()
  }
  check(true, 'every empty screen leads to importing games')
  await page.getByLabel('Chess.com username').fill('tester')
  await page.getByRole('button', { name: 'Import games' }).click()
  await page.getByRole('button', { name: /^Play the line/ }).waitFor()
  await page.getByRole('button', { name: /^Review/ }).click()
  await page.getByRole('heading', { name: 'Checking your games' }).or(page.getByRole('button', { name: 'Start', exact: true })).first().waitFor()
  check((await page.getByText('Nothing to review').count()) === 0, 'Review waits for the first check, without blaming your options')
  await tab('Games')
  await page.getByRole('heading', { name: '12 games' }).waitFor()
  await page.getByRole('status').waitFor({ state: 'detached', timeout: 90_000 })
  check((await page.getByText('Not checked').count()) === 0, 'imports 12 standard games, skips the variant, checks them all')
  await shot('games')
  const inset = await page.locator('.games li').evaluateAll((all) => Math.min(...all.map((li) => li.parentElement.getBoundingClientRect().right - li.lastElementChild.getBoundingClientRect().right)))
  check(inset >= 12, `nothing in the list of games touches its edge (${inset}px)`)
  const cut = (list) => page.locator(`${list} .opening`).evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))
  check((await page.locator('.games .opening').count()) > 12 && (await cut('.games')).length === 0, 'opening names in Games are shown in full')
  // What a finger lands on across a game with a mistake
  const slipped = page.locator('.games li', { has: page.locator('.slip') })
  const hits = await slipped.first().evaluate((li) => {
    const r = li.getBoundingClientRect(), a = li.querySelector('a').getBoundingClientRect()
    const at = (x, y) => document.elementFromPoint(x, y)?.closest('a, button')?.tagName
    return { row: [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.right - 4, r.bottom - 4], [r.left + 60, r.top + 10]].map(([x, y]) => at(x, y)), link: at(a.left + 2, a.top + 2) }
  })
  check(hits.row.every((t) => t === 'BUTTON') && hits.link === 'A', 'tapping anywhere on a game opens its mistake, and its player still links to Chess.com')

  // Narrowing the list down
  const rowsShown = () => page.locator('.games li').count()
  const withMistake = await slipped.count()
  await page.getByRole('button', { name: 'With a mistake' }).click()
  await page.getByRole('heading', { name: `${withMistake} of 12 games` }).waitFor()
  check((await rowsShown()) === withMistake, 'Games can show only those with a mistake')
  const finder = page.getByLabel('Find a game')
  await finder.fill('no such opening')
  check(await page.getByText('No games match.').isVisible(), 'a search with no result says so')
  await finder.fill('iTALian')
  const found = await rowsShown()
  check(found > 0 && (await page.locator('.games li').allInnerTexts()).every((t) => /italian/i.test(t)), 'finds games by opening')

  // Pressed well away from the button itself, for as long as a finger would
  const f6Row = page.locator('.games li', { has: page.getByRole('button', { name: 'First mistake: 2... f6' }) }).first()
  await finder.fill('')
  await f6Row.evaluate((li) => li.scrollIntoView({ block: 'center' }))
  const f6Box = await f6Row.boundingBox()
  await page.mouse.move(f6Box.x + 70, f6Box.y + 14)
  await page.mouse.down()
  await page.waitForTimeout(150)
  await page.mouse.up()
  await page.getByText('win chance').first().waitFor()
  await page.locator('.reason').waitFor()
  check(await page.getByRole('button', { name: '✗ f6', pressed: true }).isVisible(), 'a mistake in the list of games opens its explanation')
  if (phone) {
    await page.locator('.crumb').click()
    await page.getByRole('heading', { name: `${withMistake} of 12 games` }).waitFor()
    check(true, 'coming back from a mistake keeps the list as it was')
  }

  check(asked.masters > 0 && asked.lichess === 0, 'without a token, looks up master games only')

  // Mistakes
  await tab('Mistakes')
  const rows = page.locator('.list button')
  const text = await rows.allInnerTexts()
  check(text.some((t) => t.includes('5... Nxd5') && t.includes('4 games')), 'groups the repeated 5...Nxd5 mistake')
  check(text[0].includes('Nxd5'), 'ranks the common mistake first')
  await shot('mistakes')
  check((await cut('.list')).length === 0, 'and in Mistakes')
  // Going back: closes what is open, then returns to the screen before
  if (phone) {
    const tall = page.viewportSize()
    await page.setViewportSize({ width: tall.width, height: 380 })
    await page.evaluate(() => scrollTo(0, 60))
    const y = await page.evaluate(() => scrollY)
    await rows.last().click()
    await page.getByRole('button', { name: 'All mistakes' }).waitFor()
    check((await page.evaluate(() => scrollY)) === 0, 'a mistake opens at the top')
    await page.goBack()
    await rows.first().waitFor()
    await page.waitForFunction((y) => scrollY === y, y)
    check(y > 0, `swiping back closes the mistake, where you were in the list (${y}px down)`)
    await page.setViewportSize(tall)
  }
  await tab('Drill')
  // The rest of this run uses short lines
  await page.getByRole('button', { name: 'Play the line' }).click()
  const length = page.getByRole('group', { name: 'Line length' })
  check(await length.getByRole('button', { name: '8', exact: true, pressed: true }).isVisible(), 'practice lines run to move 8 unless you change it')
  await length.getByRole('button', { name: '6', exact: true }).click()
  await page.getByRole('button', { name: 'Review', exact: true }).click()
  await page.getByText('3 due today').waitFor()
  check((await page.locator('.squares').count()) === 0 && (await page.getByText('Practice as').isVisible()), 'the drill page starts with the options, not a drill')
  const go = await page.getByRole('button', { name: 'Start', exact: true }).boundingBox()
  check(go.y + go.height < page.viewportSize().height / 2, 'with Start at the top')
  await shot('setup')
  await begin()
  await page.getByText('Find a better move').waitFor()
  await page.getByRole('button', { name: 'Drill options' }).click()
  await page.getByText('More options').waitFor()
  await page.goBack()
  await page.locator('dialog').waitFor({ state: 'detached' })
  check(await page.getByRole('button', { name: 'Drill options' }).isVisible(), 'swiping back closes the options and stays on the drill')
  await page.goBack()
  await page.getByText('3 due today').waitFor()
  check(await page.getByRole('button', { name: 'Review', pressed: true }).isVisible(), 'swiping back from a drill returns to its options')
  await page.goBack()
  await rows.first().waitFor()
  check(page.url().startsWith(server.resolvedUrls.local[0]), 'swiping back again returns to the screen before')

  // Main menu
  await page.reload()
  await page.getByRole('heading', { name: 'Opening Trainer', level: 2 }).waitFor()
  if (phone) {
    const size = page.viewportSize()
    await page.setViewportSize({ width: 320, height: 568 })
    const spill = await page.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => !e.closest('.hero svg') && (e.getBoundingClientRect().right > 320.5 || (e.tagName === 'STRONG' && e.scrollWidth > e.parentElement.clientWidth + 1))).map((e) => e.outerHTML.slice(0, 80)))
    check(!spill.length && (await page.evaluate(() => document.documentElement.scrollWidth)) <= 320, `the main menu fits the smallest phones ${spill.join(' ')}`)
    await page.setViewportSize(size)
  }
  await page.getByRole('button', { name: /^Review 3 due today/ }).waitFor()
  await shot('home')
  await page.getByRole('button', { name: /^Last games/ }).click()
  await page.getByRole('button', { name: 'Last 25' }).waitFor()
  await tab('Home')
  await page.getByRole('button', { name: /^Play the line/ }).click()
  await page.getByRole('button', { name: 'Play the line', pressed: true }).waitFor()
  await tab('Home')
  check(true, 'opens on a main menu that leads to each drill')

  // Review drill
  await page.getByRole('button', { name: /^Review/ }).click()
  await as('Black', /^Italian Game/).click()
  await begin()
  await page.getByText('Find a better move').waitFor()
  check((await lead()).endsWith('5. exd5'), 'opens the drill at the position before the mistake')
  const bar = page.locator('.eval')
  const white = async () => Number(/(\d+)%/.exec((await bar.getAttribute('aria-label')) ?? '')?.[1])
  await page.locator('.eval b').waitFor()
  const before = await white()
  await (phone ? wobblyTap('f6') : square('f6').click())
  await page.waitForFunction(() => document.querySelector('[data-square="d5"]').outerHTML.includes('radial-gradient'))
  check((await marks('f6')).includes('--sq-picked') && (await marks('g8')).includes('radial-gradient') && !(await marks('a3')).includes('radial-gradient'),
    `${phone ? 'an unsteady tap' : 'a click'} marks the piece and where it can go`)
  await shot('picked')
  if (phone) {
    const [show, tabs] = [await page.getByRole('button', { name: 'Show answer' }).boundingBox(), await page.locator('.top').boundingBox()]
    check(show.y + show.height <= tabs.y, 'Show answer is in reach without scrolling')
  }
  await (phone ? square('d5').tap() : square('d5').click())
  await page.getByText('win chance').waitFor()
  await page.waitForFunction((was) => Number(/(\d+)%/.exec(document.querySelector('.eval')?.ariaLabel ?? '')?.[1]) >= was + 4, before)
  check(true, `eval bar swings to White after the mistake (${before}% to ${await white()}%)`)
  await shot('drill-wrong')
  const offset = await page.evaluate(() => {
    const board = document.querySelector('.squares > div')
    board.scrollTop = 50
    return board.scrollTop
  })
  check(offset === 0, 'the board cannot slip inside its frame')
  if (phone) {
    await page.evaluate(() => scrollTo(0, 0))
    const box = await page.getByText('win chance').boundingBox()
    check(box.y + box.height <= page.viewportSize().height, 'the verdict is visible without scrolling')
  }
  // The explanation, and playing the line out on the board
  await page.locator('.line-moves button').first().waitFor({ timeout: 20_000 })
  check(/castle|gives up/.test(await page.locator('.reason').innerText()), `gives a reason: ${await page.locator('.reason').innerText()}`)
  check(/\d of 4 opponents found/.test(await page.locator('.more').textContent()), 'says how many opponents found the reply')
  const has = (s, p) => page.waitForFunction(([s, p]) => !!document.querySelector(`[data-square="${s}"] [data-piece="${p}"]`), [s, p])
  if (phone) {
    const bar = await page.locator('.line-moves').boundingBox()
    const tabs = await page.locator('.top').boundingBox()
    check(bar.y + 36 <= tabs.y, 'board, controls, reason and line fit on one screen')
  }
  await page.getByRole('button', { name: 'Show why' }).click()
  await has('d5', 'bN')
  await has('f7', 'wN')
  await shot('drill-play')
  await has('f7', 'bK')
  check(true, 'Show why plays the line out by itself')
  await page.getByRole('button', { name: 'Reset to the position' }).click()
  await has('f6', 'bN')
  await page.getByRole('button', { name: 'Forward' }).click()
  await has('d5', 'bN')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await has('f6', 'bN')
  check(true, 'reset, forward and back work')
  if (!phone) {
    await page.keyboard.press('ArrowRight')
    await has('d5', 'bN')
    await page.keyboard.press('ArrowLeft')
    await has('f6', 'bN')
    check(true, 'the arrow keys step through the moves')
  }
  const right = await page.locator('.todo strong').innerText()
  const target = { Na5: ['c6', 'a5'], Nd4: ['c6', 'd4'], b5: ['b7', 'b5'] }[right]
  check(target, `recommends a sound move (${right})`)
  await move(...target)
  await page.getByText("You'll see this again soon").waitFor()
  const does = await page.locator('.verdict.told span').innerText()
  if (phone) {
    const [next, tabs] = [await page.getByRole('button', { name: 'Next', exact: true }).boundingBox(), await page.locator('.top').boundingBox()]
    check(next.y + next.height <= tabs.y, 'Next is in reach without scrolling')
    const told = await page.locator('.verdict.told').boundingBox()
    check(told.y + told.height <= tabs.y, `the result is readable without scrolling (${Math.round(tabs.y - told.y - told.height)}px to spare)`)
  }
  check(does.startsWith(`${right} `), `says what the right move does: ${does}`)
  check(await page.getByRole('progressbar', { name: 'done today' }).isVisible(), 'a bar shows how far through today you are')
  // A piece half way to its square, as the board draws it while it moves
  const layers = await page.evaluate(() => {
    const middle = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }
    const all = [...document.querySelectorAll('[data-square] [data-piece]')].filter((p) => !p.closest('[data-square]').dataset.square.match(/[ah18]/)).slice(0, 4)
    return all.every((p) => ['-100%, 0', '100%, 0', '0, -100%', '0, 100%'].every((by) => {
      const was = p.getAttribute('style')
      const [x, y] = middle(p)
      Object.assign(p.style, { position: 'relative', zIndex: 10, transform: `translate(${by})` })
      const [x2, y2] = middle(p)
      const top = p.contains(document.elementFromPoint(x2, y2))
      p.setAttribute('style', was)
      return (x !== x2 || y !== y2) && top
    }))
  })
  check(layers, 'a moving piece passes over the squares, not under them')
  await shot('drill-right')

  check(/^Not set by you/.test(await page.locator('.origin').innerText()) && await page.getByRole('button', { name: 'Save from here' }).isVisible(), `says the answer isn't one you set: ${(await page.locator('.origin').innerText()).replace('\n', ', ')}`)

  // Playing on from a position, past the end of anyone's games
  // Always Stockfish's first choice, as the moves played below are only right against some replies
  await page.evaluate(() => { window.chance = Math.random; Math.random = () => 0 })
  await page.getByRole('button', { name: 'Play on' }).click()
  await page.locator('.origin').getByText(/^Stockfish played /).waitFor({ timeout: 20_000 })
  const played = await lead()
  check(/^No move set here\s+Stockfish played /.test(await page.locator('.origin.engine').innerText()), 'and says when Stockfish picks the reply')
  check(played.includes(`5. exd5 ${right} 6.`), `plays on from the position: ${played.slice(-16)}`)
  await move('e8', 'e7')
  await page.getByText('win chance').waitFor({ timeout: 20_000 })
  check(/Stockfish's pick/.test(await page.locator('.origin.engine').innerText()), "and when it picks the move you are told to play")
  await shot('origin-wrong')
  await solve()
  await page.getByText('Line finished').waitFor({ timeout: 20_000 })
  const misses = page.locator('.choices li')
  check((await misses.count()) === 1 && /6\.\.\. Ke7\s+\S+/.test(await misses.first().innerText()), `a finished line lists what you missed: ${(await misses.first().innerText()).replace(/\s+/g, ' ')}`)
  await shot('line-over')
  if (phone) {
    const [fresh, tabs] = [await page.getByRole('button', { name: 'Back to drill' }).boundingBox(), await page.locator('.top').boundingBox()]
    check(fresh.y + fresh.height <= tabs.y, 'what to do next is in reach after a line')
  }
  // The whole line can be saved once it is over, and looking at it loses nothing
  await page.getByRole('button', { name: 'Save this line' }).click()
  await page.getByRole('button', { name: 'Save line' }).waitFor()
  await page.getByRole('button', { name: 'Back to drill' }).click()
  await page.getByText('Line finished').waitFor()
  check((await misses.count()) === 1, 'a finished line can be opened for saving, and the drill waits')
  await page.getByRole('button', { name: 'Try 6... Ke7 again' }).click()
  await page.getByText('Your move', { exact: true }).waitFor()
  check((await lead()).startsWith(played), 'trying again goes back to just before the mistake')
  await move('c7', 'c6')
  await page.getByText('Line finished').waitFor({ timeout: 20_000 })
  check((await misses.count()) === 0, 'practice lines stop at move 6, and a move you got right is no longer listed')
  await page.evaluate(() => { Math.random = window.chance })
  await shot('play-on')
  // On a phone by swiping back, which has to do the same as the button
  await (phone ? page.goBack() : page.getByRole('button', { name: 'Back to drill' }).click())
  await page.getByText("You'll see this again soon").waitFor()
  await page.getByRole('button', { name: 'Next', exact: true }).waitFor()
  check(true, 'playing on comes back to the drill where you left it')

  // Settings that change the weighting
  const own = page.getByRole('switch', { name: 'My games' })
  const pub = page.getByRole('switch', { name: 'Public games' })
  await page.getByRole('button', { name: 'Drill options' }).click()
  await shot('options')
  await page.getByText('More options').click()
  await pub.click()
  await own.click()
  await shot('options-more')
  check((await pub.isChecked()) && !(await own.isChecked()), 'turning off the last source switches to the other one')
  await own.click()
  await pub.click()

  const showBar = page.getByRole('switch', { name: 'Show the eval bar' })
  await showBar.click()
  check((await bar.count()) === 0, 'eval bar can be hidden')
  await showBar.click()

  // Play the line, from your own games only
  await page.getByRole('button', { name: 'Play all' }).click()
  await page.getByRole('button', { name: 'White', exact: true }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  await toSetup()
  await page.getByRole('button', { name: 'Play the line' }).click()
  await begin()
  await page.getByText('Play your first move').waitFor()
  await move('e2', 'e4')
  await page.getByText('Your move').waitFor()
  const odds = async () =>
    Object.fromEntries((await page.locator('.odds tbody tr').evaluateAll((rows) => rows.map((r) => [...r.cells].map((c) => c.textContent).join(' ')))).map((t) => [t.trim().split(/\s/)[0], Number(/(\d+)%/.exec(t)?.[1])]))
  let o = await odds()
  check(o.e5 > 50 && o.c5 < 35 && o.c6 < 20 && !('e6' in o), `own games only: ${JSON.stringify(o)}`)
  await shot('line')

  // With public games as well
  await tab('Settings')
  await page.getByText('Set up', { exact: true }).click()
  await page.getByLabel('Lichess token').fill('secret')
  await page.getByRole('button', { name: 'Save token' }).click()
  await shot('settings')
  await tab('Drill')
  await page.getByRole('button', { name: 'Play the line' }).click()
  await begin()
  await options(() => pub.click())
  await move('e2', 'e4')
  await page.getByText('Your move').waitFor()
  o = await odds()
  check(asked.lichess > 0 && o.e6 > 0, `blended with public games: ${JSON.stringify(o)}`)
  await options(() => own.click())
  await page.getByRole('button', { name: /Restart|Next line/ }).click()
  await page.getByText('Play your first move').waitFor()
  await move('e2', 'e4')
  await page.getByText('Your move').waitFor()
  o = await odds()
  check(o.e5 === 40 && o.c5 === 35 && o.e6 === 25, `public games only: ${JSON.stringify(o)}`)

  // As Black the opponent moves first, even when restarted at once
  await options(async () => {
    await page.getByRole('button', { name: 'Black', exact: true }).click()
    await own.click()
  })
  await page.getByRole('button', { name: /Restart|Next line/ }).click()
  await has('e4', 'wP')
  check(true, 'opponent opens when you have Black')

  // Playing only some openings, each with its own color
  const pickOpenings = async (button, change) => {
    await page.getByRole('button', { name: button }).click()
    await change()
    await page.getByRole('button', { name: 'Close' }).click()
  }
  await pickOpenings('Drill options', async () => {
    await page.getByRole('button', { name: 'Both', exact: true }).click()
    check(await page.getByText('Playing all. Turn some on to play only those.').isVisible(), 'every opening is played until you pick some')
    await as('White', /^Sicilian Defense/).click()
    check(await page.getByText('Playing only 1 opening, as White').isVisible(), 'the options say what you will get')
    await shot('openings')
  })
  for (let n = 0; n < 4; n++) {
    await page.getByText('Play your first move').waitFor()
    if (!n) check(await page.locator('.drill').getByText('Sicilian Defense').isVisible(), 'the drill names the opening to aim for')
    await move('e2', 'e4')
    await has('c5', 'bP')
    await page.getByText('Your move').waitFor()
    await page.getByRole('button', { name: 'Restart' }).click()
  }
  check(true, 'the opponent goes for the opening you picked, every time')
  await pickOpenings('Drill options', async () => {
    await as('White', /^Sicilian Defense/).click()
    await as('White', /^Caro-Kann Defense/).click()
  })
  await page.getByText('Play your first move').waitFor()
  await move('e2', 'e4')
  await has('c6', 'bP')
  check(true, 'and changes when you pick another')
  await toSetup()
  await page.getByRole('button', { name: 'Review', exact: true }).click()
  await as('White', /^Caro-Kann Defense/).click()
  await as('White', /^Italian Game/).click()
  await page.getByText('None in the openings you picked.').waitFor()
  check((await page.getByRole('button', { name: /^(Start|Practice more)$/ }).count()) === 0, 'there is nothing to start when no mistake matches')
  await as('White', /^Italian Game/).click()
  await as('White', /^Caro-Kann Defense/).click()
  await browse()
  await page.getByText('Playing Caro-Kann Defense').waitFor()
  await move('e2', 'e4')
  await has('c6', 'bP')
  await pickOpenings('Openings to play', async () => {
    await as('White', /^Sicilian Defense/).click()
    await as('White', /^Caro-Kann Defense/).click()
  })
  await page.getByText('Playing Sicilian Defense').waitFor()
  check((await page.locator('[data-piece]').count()) === 32 && (await page.getByText('Starting position').isVisible()), 'picking another opening in the repertoire starts a new line')
  await shot('repertoire-picked')
  await move('e2', 'e4')
  await has('c5', 'bP')
  check(true, 'the repertoire heads for it too')
  await page.reload()
  await browse()
  check(await page.getByText('Playing Sicilian Defense').isVisible(), 'picked openings are remembered')
  await pickOpenings('Openings to play', () => page.getByRole('button', { name: 'Play all' }).click())
  await page.getByText('Choose your go-to moves').waitFor()
  check((await page.locator('.icon-button.filtered').count()) === 0, 'and can be cleared at once')

  // Repertoire, and data surviving a reload
  await browse()
  await move('e2', 'e4')
  await page.getByText('Your move', { exact: true }).first().waitFor()
  check((await page.locator('[data-square$="7"] [data-piece="bP"]').count()) < 8, 'the opponent answers by itself in the repertoire')
  // Going back while a reply is on its way leaves the line alone
  await move('a2', 'a3')
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.waitForTimeout(1200)
  check((await page.locator('[data-piece="bP"]').count()) === 8 && (await page.locator('[data-square$="7"] [data-piece="bP"]').count()) === 8, 'stepping back never triggers a reply')
  await page.getByRole('button', { name: 'Forward' }).click()
  await page.getByText('Your move', { exact: true }).first().waitFor()
  // Nothing gives your move away, but what the opponent could have played is there
  const given = async () => [await page.locator('.choices .link, .choices .quiet').count(), await page.locator('.stage svg path[marker-end], .stage svg line').count()]
  const hiddenMoves = page.getByRole('button', { name: 'Show my moves' }).or(page.getByText('New to you'))
  await hiddenMoves.waitFor()
  const clues = await given()
  check(!clues.some(Boolean), `your own moves stay hidden on your turn (${clues})`)
  const toggle = await page.getByRole('switch', { name: 'Auto-reply' }).boundingBox()
  check(toggle.width === 38 && toggle.height === 22, `switches keep their shape (${toggle.width}x${toggle.height})`)
  check((await page.locator('.odds tbody tr').count()) > 0 && (await page.locator('.odds tr.on').count()) === 1 && (await page.getByText('Replies to e4').isVisible()), "the opponent's statistics stay, with the reply marked")
  await shot('repertoire-hidden')
  // A reply you have never faced: it is in the public games only
  await page.getByRole('switch', { name: 'Auto-reply' }).click()
  await page.getByRole('button', { name: 'Reset to the position' }).click()
  await move('e2', 'e4')
  await page.locator('.odds').getByRole('button', { name: 'e6', exact: true }).click()
  await page.getByText('New to you').waitFor()
  check((await page.locator('.odds tr.on').innerText()).startsWith('e6') && (await page.locator('.odds tbody tr').count()) > 1, 'even for a reply that is new to you')
  await page.getByRole('switch', { name: 'Auto-reply' }).click()
  await page.getByRole('button', { name: 'Reset to the position' }).click()
  await move('e2', 'e4')
  await page.getByText('Your move', { exact: true }).first().waitFor()
  // A line ends after six of your moves, and the next one is a tap away
  for (let n = 1; n < 6; n++) {
    await page.getByText('Your move', { exact: true }).first().waitFor()
    const chess = new Chess()
    // Pieces only, read from the board once the reply has stopped sliding: any legal move will do
    const look = () => page.evaluate(() => [...'87654321'].map((r) => [...'abcdefgh'].map((f) => { const p = document.querySelector(`[data-square="${f + r}"] [data-piece]`)?.dataset.piece; return p ? (p[0] === 'w' ? p[1] : p[1].toLowerCase()) : '1' }).join('').replace(/1+/g, (x) => x.length)).join('/'))
    let fen = ''
    for (let now = await look(); now !== fen; now = await look()) {
      fen = now
      await page.waitForTimeout(300)
    }
    chess.load(`${fen} w - - 0 1`)
    const legal = chess.moves({ verbose: true }).filter((x) => !x.promotion)
    const m = legal.find((x) => !x.captured && 'pn'.includes(x.piece)) ?? legal[0]
    await move(m.from, m.to)
    await page.locator(`[data-square="${m.to}"] [data-piece^="w"]`).waitFor()
    if (await page.getByText('Line finished').count()) break
  }
  await page.getByText('Line finished').waitFor()
  check((await page.getByText('Your move', { exact: true }).count()) === 0, 'a line in the repertoire ends')
  await shot('repertoire-over')
  const nextLine = await page.getByRole('button', { name: 'Next line' }).boundingBox()
  check(!phone || nextLine.y + nextLine.height <= (await page.locator('.top').boundingBox()).y, 'Next line is in reach without scrolling')
  await page.getByRole('button', { name: 'Next line' }).click()
  await has('e2', 'wP')
  check((await page.locator('[data-piece]').count()) === 32 && (await page.getByText('Starting position').isVisible()), 'and the next one starts from the beginning')
  await move('e2', 'e4')
  await page.getByText('Your move', { exact: true }).first().waitFor()
  // Choosing a move, then taking it back without choosing another
  await page.getByRole('button', { name: 'Reset to the position' }).click()
  check(!(await given())[0], 'and are hidden again when you start the line over')
  await page.getByRole('button', { name: 'Show my moves' }).click()
  const pickE4 = page.locator('.choices li', { hasText: 'e4' })
  await pickE4.getByRole('button', { name: 'Choose e4' }).click()
  await page.getByText('Drills now use e4').waitFor()
  check(await pickE4.getByText('Chosen').isVisible(), 'choosing a move says what it does')
  check((await given())[1] > 0, 'showing your moves brings back the arrow')
  await shot('repertoire')
  await move('e2', 'e4')
  await page.getByText('e4 is your go-to move').waitFor()
  await page.getByText('Your move', { exact: true }).first().waitFor()
  check(await page.getByText('e4 is your go-to move').isVisible(), 'after your move it says whether it was the one')
  await page.getByRole('button', { name: 'Reset to the position' }).click()
  await move('d2', 'd4')
  check(await page.getByText('Your go-to move is e4').isVisible(), 'and which it was if not')
  await page.getByText('Your move', { exact: true }).or(page.getByText('No games go further')).first().waitFor()
  await page.getByRole('button', { name: 'Reset to the position' }).click()
  await page.getByRole('button', { name: 'Show my moves' }).click()
  await page.getByRole('button', { name: 'Chosen: e4. Remove' }).click()
  await pickE4.getByRole('button', { name: 'Choose e4' }).waitFor()
  check((await page.getByText('Chosen').count()) === 0 && (await page.getByText('e4 removed').isVisible()), 'a chosen move can be removed without choosing another')
  // In a position with a mistake on record, the suggestion comes back
  await tab('Mistakes')
  const slip = rows.filter({ hasText: '6. Bg5' })
  const suggested = await slip.locator('.fix strong').innerText()
  await slip.click()
  await page.locator('.more summary').click()
  await page.getByRole('button', { name: 'Choose a different move' }).click()
  await move('b1', 'd2')
  await page.getByRole('button', { name: /^Choose .* as my go-to move$/ }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  if (!(await page.getByText('Your move', { exact: true }).count())) await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Show my moves' }).click()
  await page.getByRole('button', { name: /^Chosen: .* Remove$/ }).click()
  await page.getByText('Suggested').waitFor({ timeout: 20_000 })
  check(true, `removing a choice where you went wrong brings back a suggestion (was ${suggested})`)
  await page.reload()
  await tab('Mistakes')
  check((await rows.count()) === text.length, 'keeps everything after a reload')

  // New real games count as reviews
  const status = () => rows.filter({ hasText: '5... Nxd5' }).locator('.tag').innerText()
  const later = async (moves) => {
    games.push({ ...api(moves, 'b'), end_time: Math.floor(Date.now() / 1000) + 60 * n })
    await tab('Games')
    await page.getByRole('button', { name: 'Get new games' }).click()
    await page.getByRole('heading', { name: `${games.length - 1} games` }).waitFor()
    await page.getByRole('status').waitFor({ state: 'detached' })
    await tab('Mistakes')
  }
  check((await status()) === 'Missed', 'remembers the failed drill')
  await later(`1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 ${right} 6. d3 h6`)
  check((await status()) === 'Learning', 'playing the right move in a real game counts as a pass')
  await later('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. d4')
  check((await status()) === 'Forgotten', 'repeating the old mistake in a real game brings it back')

  // Fixing the last games, including one missed on purpose
  await tab('Drill')
  await page.getByRole('button', { name: 'Last games' }).click()
  check(await page.getByRole('heading', { name: /Mistakes in \d+ of 10 games/ }).isVisible(), 'sums up the last 10 games')
  await shot('fix')
  const start = page.getByRole('button', { name: /^Fix \d+ position/ })
  const count = Number(/\d+/.exec(await start.innerText())[0])
  await start.click()
  const answers = {}
  for (let i = 0; i < count; i++) {
    await page.getByRole('button', { name: 'Show answer' }).click()
    if (!i) check(await page.locator('.verdict.bad').getByText('You played').isVisible(), 'asking for the answer says the move shown is one you played')
    const [text, san] = /^(.*) (\S+)$/s.exec(await solve()).slice(1)
    answers[text] = san
    await page.getByRole('button', { name: 'Next', exact: true }).click()
  }
  check(await page.getByRole('progressbar', { name: `0 of ${count} fixed` }).isVisible(), 'positions you miss come round again')
  for (let i = 0; i < count; i++) {
    const text = await lead()
    const chess = new Chess()
    chess.loadPgn(text)
    const m = chess.move(answers[text])
    await move(m.from, m.to)
    const next = page.getByRole('button', { name: i === count - 1 ? 'Finish' : 'Next', exact: true })
    await next.waitFor()
    await (phone ? next.click() : page.keyboard.press('Enter'))
  }
  if (!phone) check(true, 'Enter goes on to the next position')
  await page.getByRole('heading', { name: `All ${count} fixed` }).waitFor()
  check(true, `finishes once all ${count} are right`)
  check((await page.getByText('right first time').count()) === 0, 'without rubbing in that none were right first time')
  const onward = page.getByRole('button', { name: /^Review \d+ due$/ })
  console.log('      next steps:', (await page.locator('.empty button').allInnerTexts()).join(', '))
  if (await onward.count()) {
    await onward.click()
    await page.getByRole('button', { name: 'Drills', exact: true }).waitFor()
    await page.getByText('Find a better move').waitFor()
    check(true, 'and leads on to what is due in Review')
  }
  await later('1. e4 e5 2. Nf3 f6 3. Nxe5 fxe5 4. Qh5+ g6')
  await tab('Drill')
  await page.getByRole('button', { name: 'Last games (1)' }).click()
  check(await page.getByText('drilled before').isVisible(), 'offers just the new game, and knows you had studied it')

  // Progress
  await tab('Progress')
  await page.getByRole('heading', { name: 'By opening' }).waitFor()
  const figures = await page.locator('.figures p').allInnerTexts()
  check(figures.length === 2 && /\d+%/.test(figures[0]), `progress: ${figures.map((t) => t.replaceAll('\n', ' ')).join(' | ')}`)
  const parts = (await page.locator('.learned').getAttribute('aria-label')).match(/\d+/g).map(Number)
  const [knows, outOf] = (await page.getByRole('heading', { name: 'learned' }).innerText()).match(/\d+/g).map(Number)
  check(parts[0] === knows && parts[0] + parts[1] + parts[2] === outOf, 'the bar adds up to all your mistakes')
  const workOn = page.getByRole('button', { name: 'Work on this next' })
  const opening = await workOn.locator('strong').innerText()
  await workOn.click()
  check((await page.getByLabel('Opening', { exact: true }).inputValue()) === opening && (await page.locator('.list button').count()) > 0, 'work on this next opens the mistakes in that opening')
  await page.goBack()
  await page.getByRole('heading', { name: 'By opening' }).waitFor()
  const col = page.locator('.col').last()
  await col.focus()
  check(await col.locator('.tip').isVisible(), 'chart shows details for a week')
  // All at the same moment: the page may still be scrolling to where it was
  const [plot, tip, about] = await col.evaluate((c) => [c.closest('.plot'), c.querySelector('.tip'), c.closest('.panel').querySelector('p')].map((e) => e.getBoundingClientRect().toJSON()))
  check(tip.top >= about.bottom && tip.left >= plot.left && tip.right <= plot.right,
    `the details cover no labels and stay inside the chart (${[tip.top - about.bottom, tip.left - plot.left, plot.right - tip.right].map(Math.round)} to spare)`)
  await shot('progress')
  await page.getByText('Show as a table').click()
  check((await page.locator('details tbody tr').count()) === (await page.locator('.col').count()), 'chart has a matching table')

  // Every opening in the table with mistakes leads to exactly those
  const openings = page.locator('table', { hasText: 'Opening' }).last().locator('tbody tr')
  const linked = await openings.locator('button').count()
  for (let i = 0; i < linked; i++) {
    const row = openings.filter({ has: page.locator('button') }).nth(i)
    const [name, played, rate] = [await row.locator('button span').innerText(), Number(await row.locator('td').nth(1).innerText()), parseInt(await row.locator('td').nth(3).innerText())]
    await row.locator('button').click()
    await rows.first().waitFor()
    const shown = (await rows.allInnerTexts()).reduce((n, t) => n + Number(/(\d+) games?/.exec(t)[1]), 0)
    check((await page.getByLabel('Opening', { exact: true }).inputValue()) === name && shown >= Math.round((played * rate) / 100), `${name}: ${rate}% of ${played} leads to ${shown} in the list`)
    await page.goBack()
    await page.getByRole('heading', { name: 'By opening' }).waitFor()
  }
  check(linked > 1 && (await openings.locator('button').first().boundingBox()).height >= 44, 'openings with mistakes are easy to tap')

  // PGN files
  await tab('Games')
  await page.getByRole('button', { name: 'Import options' }).click()
  await page.getByLabel('Chess.com username').fill('testre')
  await page.locator('input[type=file]').setInputFiles({
    name: 'games.pgn', mimeType: 'text/plain', buffer: Buffer.from('[White "Tester"]\n[Black "x"]\n[Result "1-0"]\n\n1. d4 d5 1-0\n'),
  })
  await page.getByText('No finished standard games by').waitFor()
  await tab('Home')
  await tab('Games')
  check(await page.getByText('tester', { exact: true }).isVisible(), 'a mistyped name with a game file is not kept')
  await page.getByRole('button', { name: 'Import options' }).click()
  await page.locator('input[type=file]').setInputFiles({
    name: 'games.pgn', mimeType: 'text/plain',
    buffer: Buffer.from('[Event "Casual"]\n[White "Tester"]\n[Black "x"]\n[Result "1-0"]\n[TimeControl "600"]\n\n1. d4 d5 2. c4 e6 1-0\n\n[Event "b"]\n[White "a"]\n[Black "b"]\n[Result "1-0"]\n\n1. e4 e5 1-0\n'),
  })
  await page.getByText('Added 1 new game (1 usable').waitFor()
  check(true, 'imports a PGN file, taking only your own games')

  await tab('Settings')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()])
  const backup = { name: 'backup.json', mimeType: 'application/json', buffer: readFileSync(await file.path()) }
  await tab('Games')
  await page.getByRole('button', { name: 'Import options' }).click()

  // A mistyped username changes nothing, and another player's games can take the place of these
  const user = page.getByLabel('Chess.com username')
  await user.fill('nobody')
  await page.getByRole('button', { name: 'Replace my games' }).click()
  await page.getByText('no player with that username').waitFor()
  const [strip, cross] = [await page.locator('.notice.bad').boundingBox(), await page.getByRole('button', { name: 'Dismiss' }).boundingBox()]
  check(strip.x + strip.width - cross.x - cross.width <= 21, 'a message closes from its far edge')
  await page.getByRole('button', { name: 'Dismiss' }).click()
  check(await page.getByText('tester', { exact: true }).isVisible(), 'a mistyped username keeps your games')
  await page.getByRole('button', { name: 'Import options' }).click()
  await user.fill('other')
  await page.getByRole('button', { name: 'Replace my games' }).click()
  await page.getByRole('heading', { name: '1 game', exact: true }).waitFor()
  check(true, "switching player replaces the old one's games")

  // A backup brings the games back, and the app fetches what was played since
  await page.getByRole('status').waitFor({ state: 'detached' })
  games.push({ ...api('1. e4 e5 2. Nf3 Nc6', 'w'), end_time: Math.floor(Date.now() / 1000) + 9_000_000 })
  await tab('Settings')
  const restore = page.locator('input[accept="application/json"]')
  await restore.setInputFiles({ ...backup, buffer: Buffer.from('null') })
  await page.getByText("isn't a backup from this app").waitFor()
  await restore.setInputFiles(backup)
  await page.getByText('It replaces the 1 game').waitFor()
  await page.waitForTimeout(200)
  const [ask, edge] = [await page.getByRole('button', { name: 'Keep mine' }).boundingBox(), phone ? (await page.locator('.top').boundingBox()).y : page.viewportSize().height]
  check(ask.y >= 0 && ask.y + ask.height <= edge, 'the question about replacing is in view')
  await shot('restore')
  await page.getByRole('button', { name: 'Keep mine' }).click()
  await tab('Games')
  check(await page.getByText('other', { exact: true }).isVisible(), 'a backup replaces nothing until you agree')
  await tab('Settings')
  await restore.setInputFiles(backup)
  await page.getByRole('button', { name: 'Replace', exact: true }).click()
  await page.getByText('Backup restored').waitFor()
  await tab('Games')
  await page.getByText('tester', { exact: true }).waitFor()
  await page.getByRole('heading', { name: `${games.length} games` }).waitFor()
  check(true, 'restoring a backup brings games back and catches up on new ones')

  // What you have learned is kept apart from what is left
  await tab('Mistakes')
  await rows.first().waitFor()
  const total = await rows.count()
  const learnt = JSON.parse(backup.buffer.toString())
  const top = learnt.entries.find((e) => e.key.startsWith('r1bqkb1r/ppp2ppp/2n2n2/3Pp1N1') && e.color === 'b')
  Object.assign(top, { card: { ...top.card, stage: 5 }, history: [{ at: Date.now() - 86_400_000, ok: true, from: 'drill' }] })
  await tab('Settings')
  await restore.setInputFiles({ ...backup, buffer: Buffer.from(JSON.stringify(learnt)) })
  await page.getByRole('button', { name: 'Replace', exact: true }).click()
  await page.getByText('Backup restored').waitFor()
  await page.getByRole('status').waitFor({ state: 'detached' })
  await tab('Mistakes')
  await page.getByRole('button', { name: `To learn (${total - 1})`, pressed: true }).waitFor()
  check((await rows.count()) === total - 1 && !(await rows.filter({ hasText: '5... Nxd5' }).count()), 'learned mistakes leave the list of those to learn')
  await page.getByRole('button', { name: 'Learned (1)' }).click()
  check((await rows.count()) === 1 && (await rows.first().innerText()).includes('5... Nxd5'), 'and have a list of their own')
  await shot('learned')
  await rows.first().click()
  await page.locator('.reason').waitFor()
  await page.getByText('Details', { exact: true }).click()
  await page.getByRole('button', { name: 'Choose a different move' }).click()
  await page.getByRole('button', { name: 'Choose a different move' }).waitFor({ state: 'detached' })
  await page.goBack()
  await page.getByRole('button', { name: '✗ Nxd5', pressed: true }).waitFor()
  check(true, 'coming back from the repertoire finds the same mistake open')
  if (phone) await page.goBack()
  await page.getByRole('button', { name: 'Learned (1)', pressed: true }).waitFor()
  check((await rows.count()) === 1, 'in the same list')

  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(wide <= 0, 'no sideways scrolling')
  // Home Screen icon: in the page itself, and every other place a phone may look
  const icons = await page.evaluate(async () => {
    const size = async (src) => { const i = new Image(); i.src = src; await i.decode(); return `${i.naturalWidth}x${i.naturalHeight}` }
    const at = document.querySelector('link[rel=manifest]').href
    const list = (await (await fetch(at)).json()).icons
    return {
      touch: document.querySelector('link[rel=apple-touch-icon]').href.slice(0, 22), touchSize: await size(document.querySelector('link[rel=apple-touch-icon]').href),
      list: await Promise.all(list.map(async (i) => i.sizes === (await size(new URL(i.src, at))) && i.sizes)),
      named: await Promise.all(['apple-touch-icon.png', 'apple-touch-icon-precomposed.png'].map((n) => size(new URL(n, at)))),
    }
  })
  check(icons.touch === 'data:image/png;base64,' && icons.touchSize === '180x180' && icons.named.every((n) => n === '180x180') && icons.list.every(Boolean) && icons.list.includes('180x180'),
    'the Home Screen icon is there wherever an iPhone looks for it')

  // Installed app: opens offline, and Stockfish still answers
  if (phone) {
    for (const standalone of [false, true]) {
      const ios = await browser.newContext({ ...setup, serviceWorkers: 'block' })
      await ios.addInitScript((v) => Object.defineProperty(navigator, 'standalone', { value: v }), standalone)
      const first = await ios.newPage()
      await first.goto(page.url())
      await first.getByRole('button', { name: 'Import games' }).waitFor()
      check((await first.getByText('Add to Home Screen').count()) === (standalone ? 0 : 1), `the Home Screen note is ${standalone ? 'gone once installed' : 'shown in Safari'}`)
      await first.getByRole('navigation').getByRole('button', { name: 'Games' }).click()
      await first.getByLabel('Chess.com username').waitFor()
      check((await first.getByText('Add to Home Screen').count()) === (standalone ? 0 : 1), 'and the same where Games offers to import')
      await first.getByRole('navigation').getByRole('button', { name: 'Home' }).click()
      if (!standalone) await first.screenshot({ path: shots && `${shots}/phone-safari.png` })
      await ios.close()
    }
  }
  // Stockfish giving no answers: nothing may be called fine
  const quiet = async () => {
    const context = await browser.newContext({ ...setup, serviceWorkers: 'block' })
    const silent = await context.newPage()
    silent.setDefaultTimeout(12_000)
    await silent.route('https://api.chess.com/**', (r) =>
      r.fulfill({ headers, json: r.request().url().endsWith('/archives') ? { archives: [`https://api.chess.com/pub/player/tester/games/${month}`] } : { games } }))
    await silent.route('https://explorer.lichess.org/**', (r) => r.abort())
    await silent.route('**/engine/*.js', (r) =>
      r.fulfill({ contentType: 'text/javascript', body: "onmessage = (e) => String(e.data).startsWith('go') && postMessage('bestmove (none)')" }))
    await silent.goto(page.url())
    return silent
  }
  const unread = await quiet()
  await unread.getByLabel('Chess.com username').fill('tester')
  await unread.getByRole('button', { name: 'Import games' }).click()
  await unread.getByText(/^\d+ games not checked yet$/).waitFor()
  check(await unread.getByRole('button', { name: 'Check now' }).isVisible(), 'the main menu offers to finish checking')
  check((await unread.getByText('Ready once your games are checked').count()) === 2, 'and does not claim there is nothing to review')
  if (shots) await unread.screenshot({ path: `${shots}/${device}-unchecked-home.png` })
  for (const t of ['Drill', 'Mistakes', 'Progress']) {
    await unread.getByRole('navigation').getByRole('button', { name: t }).click()
    await unread.getByRole('heading', { name: "Your games aren't checked yet" }).waitFor()
    if (t === 'Drill') await unread.getByRole('button', { name: 'Review', exact: true }).click()
    await unread.getByRole('button', { name: 'Check now' }).waitFor()
  }
  check(true, 'and so do the screens that are waiting for it')
  if (shots) await unread.screenshot({ path: `${shots}/${device}-unchecked.png` })
  // Settings
  await unread.getByRole('navigation').getByRole('button', { name: 'Home' }).click()
  await unread.getByRole('button', { name: 'Settings' }).click()
  const offer = await unread.locator('.notice', { hasText: 'not checked yet' }).boundingBox()
  const floor = phone ? (await unread.locator('.top').boundingBox()).y : unread.viewportSize().height
  check(offer.y > 0 && offer.y + offer.height <= floor, 'after a change in Settings, Check now is always in view')
  const centered = await unread.getByText('Restore backup', { exact: true }).evaluate((e) => {
    const text = document.createRange()
    text.selectNodeContents(e.firstChild)
    const [a, b] = [text.getBoundingClientRect(), e.getBoundingClientRect()]
    return Math.abs(a.x + a.width / 2 - b.x - b.width / 2)
  })
  check(centered < 2, 'button text is centered')
  check(!/Invalid|\(/.test(await unread.getByText(/^Updated /).innerText()), `shows when the app was updated: ${await unread.getByText(/^Updated /).innerText()}`)
  if (shots) await unread.screenshot({ path: `${shots}/${device}-settings-top.png` })
  const fetched = unread.waitForRequest(/api\.chess\.com.*archives/)
  await unread.getByLabel('Import', { exact: true }).selectOption('Last 12 months')
  await fetched
  check(true, 'looking further back fetches those games at once')
  await unread.getByText('not checked yet').waitFor()
  check(!(await unread.getByRole('button', { name: 'Delete everything' }).isVisible()), 'deleting everything takes two steps')
  await unread.getByText('Delete all data').click()
  await unread.getByRole('button', { name: 'Delete everything' }).click()
  await unread.getByRole('navigation').getByRole('button', { name: 'Home' }).click()
  await unread.getByLabel('Chess.com username').waitFor()
  check(true, 'and then starts afresh')
  await unread.context().close()

  const silent = await quiet()
  await silent.getByRole('button', { name: 'Settings' }).click()
  await silent.locator('input[accept="application/json"]').setInputFiles(backup)
  const nav = silent.getByRole('navigation')
  await nav.getByRole('button', { name: 'Games' }).click()
  await silent.getByText('1 game not checked yet').waitFor()
  check((await silent.getByText('Not checked', { exact: true }).count()) === 1, 'a game Stockfish never answered for stays unchecked')
  await nav.getByRole('button', { name: 'Drill' }).click()
  await silent.getByRole('button', { name: 'Review', exact: true }).click()
  await silent.getByRole('button', { name: 'Both', exact: true }).click()
  await as('Black', /^Italian Game/, silent).click()
  await silent.getByRole('button', { name: /^(Start|Practice more)$/ }).click()
  await silent.getByText('Find a better move').waitFor()
  for (const sq of ['h7', 'h6']) await silent.locator(`[data-square="${sq}"]`).click()
  await silent.getByText("Couldn't check that move").waitFor()
  check((await silent.getByText('is fine too').count()) === 0, 'a move Stockfish never answered for is not called fine')
  await silent.context().close()

  const app = await browser.newContext(setup)
  const offline = await app.newPage()
  await offline.goto(server.resolvedUrls.local[0])
  await offline.evaluate(() => navigator.serviceWorker.ready)
  await app.setOffline(true)
  await offline.reload()
  await offline.getByRole('navigation').getByRole('button', { name: 'Repertoire' }).click()
  await offline.getByRole('button', { name: 'Browse moves on the board' }).click()
  await offline.locator('.eval b').waitFor({ timeout: 12_000 })
  check(true, 'opens offline with Stockfish working')

  // The browser itself logs the 404 for the mistyped name.
  const odd = problems.filter((x) => !x.includes('404'))
  check(!odd.length, 'no browser errors ' + odd.join(' | '))
} catch (e) {
  console.error(String(e), '\nBrowser errors:', problems, '\nOn screen:\n' + (await page?.locator('body').innerText()))
  process.exitCode = 1
} finally {
  await browser.close()
  await server.close()
}
