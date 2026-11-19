'use client'

import { useEffect } from 'react'

/**
 * Registers the offline service worker in production builds, and asks the
 * browser not to evict this origin's storage, so drill progress outlives a
 * full phone.
 *
 * `sw.js` is written into the static export by scripts/build-sw.mjs; there is
 * none in `next dev`, so nothing is registered there.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return
    if (!('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // Offline or blocked: the app still works online, it just will not cache.
    })
    void navigator.storage?.persist?.().catch(() => {})
  }, [])
  return null
}
