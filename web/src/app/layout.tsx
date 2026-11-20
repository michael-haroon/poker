import type { Metadata, Viewport } from 'next'
// Archivo variable, self-hosted: one family worked across its width and weight
// axes, and served from the app itself so it renders the same offline.
import '@fontsource-variable/archivo/wdth.css'
import './globals.css'
import { ServiceWorker } from '../components/ui/ServiceWorker'
import { BOOT_CHECK } from './boot-check'

export const metadata: Metadata = {
  title: 'Reads — poker player-type trainer',
  description:
    'Practise identifying live player types and putting them on ranges, against opponents whose tendencies shift.',
  // Private trainer: never ask to be indexed, even if a URL leaks.
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  appleWebApp: {
    capable: true,
    title: 'Reads',
    // Content runs under the status bar; pages pad by the safe-area insets.
    statusBarStyle: 'black-translucent',
  },
  // Next emits only the standard `mobile-web-app-capable`. iOS still reads the
  // Apple name when the manifest cannot be fetched, which a login wall in front
  // of the site can cause, since manifests are fetched without cookies.
  other: { 'apple-mobile-web-app-capable': 'yes' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Lets the page reach under the notch and home indicator; globals.css pads it back.
  viewportFit: 'cover',
  themeColor: '#1e262b',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* Runs before the app's own scripts, so a failed start says why. */}
        <script dangerouslySetInnerHTML={{ __html: BOOT_CHECK }} />
      </head>
      <body className="min-h-screen antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  )
}
