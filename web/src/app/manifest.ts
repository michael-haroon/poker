import type { MetadataRoute } from 'next'

// Generated into out/manifest.webmanifest at build time.
export const dynamic = 'force-static'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Reads — poker trainer',
    short_name: 'Reads',
    description: 'Poker reads and pot odds practice.',
    id: '/',
    // The home-screen icon opens straight into the price drill.
    start_url: '/odds/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#1e262b',
    theme_color: '#1e262b',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
