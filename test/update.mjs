// Checks that an open app moves to a newly published version. Usage: npm run build && node test/update.mjs
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join } from 'node:path'

const { chromium, devices } = createRequire(import.meta.url)('playwright')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png' }

// Each "version" is the same build with a marker in its page, and a worker that knows about it.
let version = 1
const page = () => readFileSync('dist/index.html', 'utf8').replace('<html', `<html data-version="${version}"`)
const worker = () => {
  const hash = createHash('md5').update(page()).digest('hex')
  return readFileSync('dist/sw.js', 'utf8').replace(/(url:"index\.html",revision:")\w+/, `$1${hash}`)
}
const server = createServer((req, res) => {
  const path = req.url.split('?')[0].replace(/\/$/, '/index.html')
  const file = join('dist', path)
  if (!existsSync(file)) return res.writeHead(404).end()
  const body = path === '/index.html' ? page() : path === '/sw.js' ? worker() : readFileSync(file)
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'text/plain', 'cache-control': 'no-cache' }).end(body)
}).listen(4195)

function check(ok, what) {
  if (!ok) throw new Error('FAILED: ' + what)
  console.log('ok  ' + what)
}

const browser = await chromium.launch()
try {
  check(readdirSync('dist').includes('sw.js') && worker() !== readFileSync('dist/sw.js', 'utf8'), 'the worker lists the page it saves')
  const app = await (await browser.newContext(devices['iPhone 13'])).newPage()
  app.setDefaultTimeout(12_000)
  const showing = (n) => app.locator(`html[data-version="${n}"]`).waitFor({ state: 'attached' })
  // What a phone does when you switch back to an app that is still open.
  const resume = () => app.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

  await app.goto('http://localhost:4195/')
  await app.evaluate(() => navigator.serviceWorker.ready)
  await app.waitForFunction(() => navigator.serviceWorker.controller)
  await showing(1)

  version = 2
  await resume()
  await showing(2)
  check(true, 'on the main menu, it switches to a new version by itself')

  await app.getByRole('navigation').getByRole('button', { name: 'Repertoire' }).click()
  version = 3
  await resume()
  await app.getByText('New version ready').waitFor()
  await showing(2)
  check(true, 'elsewhere, it asks first')
  await app.getByRole('button', { name: 'Update' }).click()
  await showing(3)
  check(true, 'Update switches to the new version')

  await app.getByRole('button', { name: 'Settings' }).click()
  await app.getByRole('button', { name: 'Check for updates' }).click()
  await app.getByText("You're up to date.").waitFor()
  check(true, 'Settings can check by hand')
} catch (e) {
  console.error(String(e))
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
