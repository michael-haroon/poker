'use client'

import { useEffect } from 'react'

/**
 * Marks the app as started (for the startup check in the page head),
 * registers the offline service worker in production builds, and asks the
 * browser not to evict this origin's storage, so drill progress outlives a
 * full phone.
 *
 * `sw.js` is written into the static export by scripts/build-sw.mjs; there is
 * none in `next dev`, so nothing is registered there.
 */
export function ServiceWorker() {
  useEffect(() => {
    // The app is running: stand down the startup check in the page head.
    const w = window as Window & { __readsStarted?: boolean }
    w.__readsStarted = true
    document.getElementById('boot-check')?.remove()
    if (process.env.NODE_ENV !== 'production') return
    if (!('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // Offline or blocked: the app still works online, it just will not cache.
    })
    void navigator.storage?.persist?.().catch(() => {})
  }, [])
  return null
}
