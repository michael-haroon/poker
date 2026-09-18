/**
 * Seedable PRNG. Every hand records its seed so a hand can be replayed exactly
 * for review, bug reports and tests.
 *
 * xoshiro128** — fast, good statistical quality, 128-bit state.
 */

export interface Rng {
  /** float in [0, 1) */
  next(): number
  /** integer in [0, n) */
  int(n: number): number
  /** Fisher-Yates in place. */
  shuffle<T>(arr: T[] | Uint8Array): void
  /** Pick one element uniformly. */
  pick<T>(arr: readonly T[]): T
  /** Current 32-bit state, for persisting mid-hand. */
  state(): [number, number, number, number]
}

function splitmix32(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x9e3779b9) | 0
    let t = a ^ (a >>> 16)
    t = Math.imul(t, 0x21f0aaad)
    t = t ^ (t >>> 15)
    t = Math.imul(t, 0x735a2d97)
    return (t ^ (t >>> 15)) >>> 0
  }
}

export function makeRng(seed: number): Rng {
  const sm = splitmix32(seed >>> 0)
  let s0 = sm(), s1 = sm(), s2 = sm(), s3 = sm()
  if ((s0 | s1 | s2 | s3) === 0) s0 = 1

  const nextUint32 = (): number => {
    const r = Math.imul(rotl(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0
    const t = (s1 << 9) >>> 0
    s2 ^= s0
    s3 ^= s1
    s1 ^= s2
    s0 ^= s3
    s2 ^= t
    s3 = rotl(s3, 11)
    return r
  }

  const next = () => nextUint32() / 4294967296

  const int = (n: number) => {
    // Multiply-shift: unbiased enough for game use, one multiply.
    return (nextUint32() * n) / 4294967296 | 0
  }

  return {
    next,
    int,
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = int(i + 1)
        const t = arr[i]!
        ;(arr as any)[i] = arr[j]!
        ;(arr as any)[j] = t
      }
    },
    pick(arr) {
      return arr[int(arr.length)]!
    },
    state: () => [s0, s1, s2, s3],
  }
}

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0
}

/** Sample an index from unnormalised weights. Returns -1 if total weight is 0. */
export function sampleWeighted(weights: ArrayLike<number>, rng: Rng): number {
  let total = 0
  for (let i = 0; i < weights.length; i++) total += weights[i]!
  if (total <= 0) return -1
  let r = rng.next() * total
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i]!
    if (r < 0) return i
  }
  for (let i = weights.length - 1; i >= 0; i--) if (weights[i]! > 0) return i
  return -1
}
