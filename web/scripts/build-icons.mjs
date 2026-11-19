// Renders the home-screen icons into public/icons/ from one SVG, using the
// Chromium that playwright-core already has cached. `node scripts/build-icons.mjs`.
//
// The mark is a bone card with a spade in suit ink on the slate page colour:
// no amber, which the app keeps for reads about players. Backgrounds are opaque
// because iOS fills transparent icon pixels with black.
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const out = new URL('../public/icons/', import.meta.url)
mkdirSync(out, { recursive: true })

const SPADE =
  'M50 6 C33 28 12 42 12 61 C12 75 23 84 35 84 C41 84 45.5 81 48 77 C47.5 85 44 91 37 95 L63 95 C56 91 52.5 85 52 77 C54.5 81 59 84 65 84 C77 84 88 75 88 61 C88 42 67 28 50 6 Z'

/** `inset` is the share of the canvas the card's height takes. Maskable icons need a smaller card. */
function svg(size, inset) {
  const ch = size * inset
  const cw = ch * 0.72
  const x = (size - cw) / 2
  const y = (size - ch) / 2
  const r = cw * 0.07
  const s = cw * 0.62
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <defs>
      <radialGradient id="well" cx="50%" cy="42%" r="75%">
        <stop offset="0" stop-color="#27333a"/>
        <stop offset="0.7" stop-color="#1e262b"/>
        <stop offset="1" stop-color="#171e22"/>
      </radialGradient>
    </defs>
    <rect width="${size}" height="${size}" fill="url(#well)"/>
    <rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="${r}" fill="#e8e4da"/>
    <g transform="translate(${(size - s) / 2} ${(size - s) / 2 + ch * 0.02}) scale(${s / 100})">
      <path d="${SPADE}" fill="#20282e"/>
    </g>
  </svg>`
}

const ICONS = [
  { file: 'icon-192.png', size: 192, inset: 0.66 },
  { file: 'icon-512.png', size: 512, inset: 0.66 },
  // Maskable: the safe zone is the central 80% circle, so keep the card inside it.
  { file: 'icon-maskable-512.png', size: 512, inset: 0.52 },
  // iOS rounds the corners itself and ignores the manifest icons.
  { file: 'apple-touch-icon.png', size: 180, inset: 0.66 },
  { file: 'favicon-32.png', size: 32, inset: 0.8 },
]

/** The newest cached headless shell, in case playwright-core wants a revision that is not downloaded. */
function cachedShell() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  if (!existsSync(cache)) return undefined
  const dirs = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse()
  for (const d of dirs) {
    for (const arch of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
      const exe = join(cache, d, arch, 'chrome-headless-shell')
      if (existsSync(exe)) return exe
    }
  }
  return undefined
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? cachedShell() })
const page = await browser.newPage()
for (const { file, size, inset } of ICONS) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<html><body style="margin:0">${svg(size, inset)}</body></html>`)
  await page.screenshot({ path: new URL(file, out).pathname, clip: { x: 0, y: 0, width: size, height: size } })
  console.log('wrote', file)
}
await browser.close()
