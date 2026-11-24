// Checks the static export works as an installed app with no network:
// `pnpm build && node scripts/check-offline.mjs`.
//
// Loads the app once online so the service worker precaches it, then cuts the
// network and relaunches: the drill must render in Archivo, a spot must be
// playable, its tally must survive a relaunch, and the reads trainer's equity
// worker must start from cache.
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, devices } from 'playwright-core'

const PORT = 3111
const BASE = `http://localhost:${PORT}`

function cachedShell() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  if (!existsSync(cache)) return undefined
  for (const d of readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse()) {
    for (const arch of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
      const exe = join(cache, d, arch, 'chrome-headless-shell')
      if (existsSync(exe)) return exe
    }
  }
  return undefined
}

const server = spawn(process.execPath, [fileURLToPath(new URL('./serve-out.mjs', import.meta.url))], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: 'ignore',
})
const failures = []
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? cachedShell() })
try {
  await new Promise((r) => setTimeout(r, 400))
  const context = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))

  // First launch, online: install and precache.
  await page.goto(`${BASE}/odds/`)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 10_000 }).catch(() => {})
  if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) await page.reload()
  check(await page.evaluate(() => navigator.serviceWorker.controller !== null), 'service worker controls the page')

  // Everything after this has no network.
  await context.setOffline(true)
  server.kill()

  await page.goto(`${BASE}/odds/`)
  await page.getByRole('heading', { name: 'The price' }).waitFor({ timeout: 10_000 })
  check(true, 'drill opens offline')
  check(
    await page.evaluate(async () => {
      await document.fonts.ready
      return [...document.fonts].some((f) => f.family.includes('Archivo') && f.status === 'loaded')
    }),
    'Archivo loads offline',
  )

  // Answer whichever spot was dealt: Fold on a call spot, Check on a bet spot.
  const answer = page.getByRole('button', { name: /^(Fold|Check)\b/ }).first()
  await answer.click()
  await page.getByRole('button', { name: /Next hand/ }).waitFor()
  check(true, 'a spot can be played offline')
  const played = await page.evaluate(() => {
    const t = JSON.parse(localStorage.getItem('poker-trainer-odds') ?? '{}').state?.tallies ?? {}
    return Object.values(t).reduce((n, x) => n + x.n, 0)
  })

  // Relaunch, still offline: the tally must still be there.
  await page.close()
  const again = await context.newPage()
  again.on('pageerror', (e) => errors.push(e.message))
  await again.goto(`${BASE}/odds/`)
  await again.getByRole('heading', { name: 'The price' }).waitFor()
  const after = await again.evaluate(() => {
    const t = JSON.parse(localStorage.getItem('poker-trainer-odds') ?? '{}').state?.tallies ?? {}
    return Object.values(t).reduce((n, x) => n + x.n, 0)
  })
  check(after === played && played > 0, `tally persists across relaunch (${after} spot)`)

  // The reads trainer: its equity worker has to start from cache too.
  await again.addInitScript(() => {
    const W = window.Worker
    window.__workerErrors = []
    window.__workers = 0
    window.Worker = class extends W {
      constructor(url, opts) {
        super(url, opts)
        window.__workers++
        this.addEventListener('error', (e) => window.__workerErrors.push(e.message || 'load failed'))
      }
    }
  })
  await again.goto(`${BASE}/train/`)
  await again.waitForTimeout(3000)
  const call = again.getByRole('button', { name: /^(Call|Check)\b/ }).first()
  if (await call.isVisible().catch(() => false)) await call.click()
  await again.waitForTimeout(3000)
  const w = await again.evaluate(() => ({ n: window.__workers, errors: window.__workerErrors }))
  check(w.n > 0 && w.errors.length === 0, `equity worker starts offline (${w.n} started, errors: ${w.errors.join('; ') || 'none'})`)

  // The range builder: page loads from cache and deals a hand.
  await again.goto(`${BASE}/build/`)
  const deal = again.getByRole('button', { name: /^Deal$/ })
  await deal.click({ timeout: 5000 }).catch(() => {})
  await again.waitForTimeout(2000)
  const dealt = await again.getByLabel('Hand range grid').first().isVisible().catch(() => false)
  check(dealt, 'range builder deals offline')

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
} finally {
  await browser.close()
  server.kill()
}
if (failures.length) {
  console.log(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nAll offline checks passed.')
