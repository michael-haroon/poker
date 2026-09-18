import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Reads — poker player-type trainer',
  description:
    'Practise identifying live player types and putting them on ranges, against opponents whose tendencies shift.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* Archivo variable: one family worked across its width and weight axes. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Archivo:ital,wdth,wght@0,62..125,400..700;1,62..125,400..700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  )
}
