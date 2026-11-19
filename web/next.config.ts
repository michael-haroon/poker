import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Everything runs in the browser, so the app ships as plain files in `out/`:
  // hostable behind a login anywhere, and cacheable whole for offline play.
  output: 'export',
  // `/odds/index.html` rather than `/odds.html`, so any static host serves
  // `/odds/` without rewrite rules, and the service worker caches one URL per page.
  trailingSlash: true,
  reactStrictMode: true,
  typedRoutes: false,
  // The dev overlay badge sits on top of the action buttons at the bottom left.
  devIndicators: false,
}

export default nextConfig
