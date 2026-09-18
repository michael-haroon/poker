/**
 * Typed proxy to the equity worker, created lazily and warmed on first use.
 *
 * Falls back to running in the main thread when Workers are unavailable, so tests
 * and server rendering do not have to special-case it.
 */

import * as Comlink from 'comlink'
import type { EquityWorkerApi } from './equity.worker'

let proxy: Comlink.Remote<EquityWorkerApi> | null = null
let fallback: EquityWorkerApi | null = null

export function equityWorker(): Comlink.Remote<EquityWorkerApi> | EquityWorkerApi {
  if (proxy) return proxy
  if (fallback) return fallback
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    // No worker available: run in place. Correct, just not off the main thread.
    throw new Error('worker unavailable; call loadFallback() first')
  }
  const worker = new Worker(new URL('./equity.worker.ts', import.meta.url), { type: 'module' })
  proxy = Comlink.wrap<EquityWorkerApi>(worker)
  void proxy.warmUp()
  return proxy
}

/** Main-thread fallback, used when Workers are not available. */
export async function loadFallback(): Promise<EquityWorkerApi> {
  if (!fallback) {
    const [{ equityVsRange, equityMultiway }, { scoreDecision }, { scoreRange }] = await Promise.all([
      import('../engine/equity'),
      import('../scoring/action-ev'),
      import('../scoring/range-accuracy'),
    ])
    fallback = {
      score: (state, villains, chosen, opts) => scoreDecision(state, villains, chosen, opts),
      rangeAccuracy: (u, t, b, o) => scoreRange(u, t, b, o),
      equity: (hero, villain, board, opts) => equityVsRange(hero, villain, board, opts),
      equityMulti: (hero, villains, board, opts) => equityMultiway(hero, villains, board, opts),
      warmUp: () => true,
    }
  }
  return fallback
}

export function resetWorker(): void {
  proxy = null
  fallback = null
}
