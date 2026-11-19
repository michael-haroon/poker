// Serves the static export in `out/` the way a static host would, so the
// exported build (worker, service worker, manifest) can be checked locally
// before anything is uploaded. `pnpm build && pnpm start`.
import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('../out', import.meta.url)))
const port = Number(process.env.PORT ?? 3100)

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

function fileFor(urlPath) {
  const safe = normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '')
  let p = join(root, safe)
  if (!p.startsWith(root)) return null
  try {
    if (statSync(p).isDirectory()) p = join(p, 'index.html')
    statSync(p)
    return p
  } catch {
    return null
  }
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  // A static host redirects `/odds` to `/odds/` under trailingSlash.
  if (!extname(url.pathname) && !url.pathname.endsWith('/')) {
    res.writeHead(308, { Location: `${url.pathname}/${url.search}` }).end()
    return
  }
  const file = fileFor(url.pathname)
  if (!file) {
    res.writeHead(404, { 'Content-Type': TYPES['.html'] })
    createReadStream(join(root, '404.html')).pipe(res)
    return
  }
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    // The service worker must always be revalidated or updates never land.
    'Cache-Control': file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=0',
  })
  createReadStream(file).pipe(res)
}).listen(port, () => console.log(`Serving ${root} on http://localhost:${port}`))
