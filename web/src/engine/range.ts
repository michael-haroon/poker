/**
 * Range representation.
 *
 * Two views of the same thing:
 *   RangeWeights  Float32Array(169)  — what the user paints on the 13x13 grid
 *   ComboWeights  Float32Array(1326) — what the engine reasons about
 *
 * The engine view is the authoritative one because card removal (blockers)
 * operates on specific combos: if a king is on the board, KK has 3 combos left,
 * not 6, and that changes both equity and the combinatorics the user is being
 * trained to count.
 */

import type { Card } from './cards'
import {
  NUM_CLASSES,
  NUM_COMBOS,
  COMBOS_OF_CLASS,
  CLASS_OF_COMBO,
  COMBO_HI,
  COMBO_LO,
  CLASS_INFO,
  classIndexOf,
  parseClassList,
  type ClassIndex,
  type ComboIndex,
} from './hand-classes'

export type RangeWeights = Float32Array // length 169, each 0..1
export type ComboWeights = Float32Array // length 1326, each 0..1

export const emptyRange = (): RangeWeights => new Float32Array(NUM_CLASSES)
export const emptyCombos = (): ComboWeights => new Float32Array(NUM_COMBOS)

export function fullRange(weight = 1): RangeWeights {
  return new Float32Array(NUM_CLASSES).fill(weight)
}

/** Build a range from class names or a range string ("77+, A2s+, KQo"). */
export function rangeFrom(spec: string | readonly string[], weight = 1): RangeWeights {
  const r = emptyRange()
  const names = typeof spec === 'string' ? null : spec
  const indices = names ? names.map((n) => classIndexOf(n)) : parseClassList(spec as string)
  for (const i of indices) r[i] = weight
  return r
}

export function cloneRange(r: RangeWeights): RangeWeights {
  return new Float32Array(r)
}

/** Union, taking the max weight per class. */
export function unionRange(...ranges: RangeWeights[]): RangeWeights {
  const out = emptyRange()
  for (const r of ranges) for (let i = 0; i < NUM_CLASSES; i++) if (r[i]! > out[i]!) out[i] = r[i]!
  return out
}

/** Blocker set as a 52-length flag array. */
export type Blockers = Uint8Array

export function blockersFrom(...cardGroups: (ArrayLike<Card> | null | undefined)[]): Blockers {
  const b = new Uint8Array(52)
  for (const g of cardGroups) {
    if (!g) continue
    for (let i = 0; i < g.length; i++) b[g[i]!] = 1
  }
  return b
}

/**
 * Expand class weights to combo weights, zeroing every combo that uses a
 * blocked card. Each combo of a class inherits the class weight.
 */
export function expandToCombos(r: RangeWeights, blockers?: Blockers): ComboWeights {
  const out = new Float32Array(NUM_COMBOS)
  for (let ci = 0; ci < NUM_CLASSES; ci++) {
    const w = r[ci]!
    if (w <= 0) continue
    const combos = COMBOS_OF_CLASS[ci]!
    for (let k = 0; k < combos.length; k++) {
      const idx = combos[k]!
      if (blockers && (blockers[COMBO_HI[idx]!] || blockers[COMBO_LO[idx]!])) continue
      out[idx] = w
    }
  }
  return out
}

/**
 * Collapse combo weights back to per-class weights: the mean weight over the
 * class's unblocked combos. A class with every combo blocked collapses to 0.
 */
export function collapseToClasses(cw: ComboWeights, blockers?: Blockers): RangeWeights {
  const out = emptyRange()
  for (let ci = 0; ci < NUM_CLASSES; ci++) {
    const combos = COMBOS_OF_CLASS[ci]!
    let sum = 0
    let n = 0
    for (let k = 0; k < combos.length; k++) {
      const idx = combos[k]!
      if (blockers && (blockers[COMBO_HI[idx]!] || blockers[COMBO_LO[idx]!])) continue
      sum += cw[idx]!
      n++
    }
    out[ci] = n === 0 ? 0 : sum / n
  }
  return out
}

/** Zero out every combo containing a blocked card. Mutates in place. */
export function applyBlockers(cw: ComboWeights, blockers: Blockers): ComboWeights {
  for (let idx = 0; idx < NUM_COMBOS; idx++) {
    if (cw[idx]! > 0 && (blockers[COMBO_HI[idx]!] || blockers[COMBO_LO[idx]!])) cw[idx] = 0
  }
  return cw
}

/** Weighted combo count: the effective number of combinations in the range. */
export function comboCount(cw: ComboWeights): number {
  let n = 0
  for (let i = 0; i < NUM_COMBOS; i++) n += cw[i]!
  return n
}

/** Unweighted count of combos with any weight at all. */
export function nonZeroComboCount(cw: ComboWeights): number {
  let n = 0
  for (let i = 0; i < NUM_COMBOS; i++) if (cw[i]! > 0) n++
  return n
}

/** Combo count of a class range, respecting blockers. */
export function rangeComboCount(r: RangeWeights, blockers?: Blockers): number {
  return comboCount(expandToCombos(r, blockers))
}

/**
 * Percentage of the villain's possible holdings that this range covers.
 * Denominator is the number of unblocked combos, not a flat 1326, so the number
 * stays meaningful once a board is out.
 */
export function percentOfDeck(cw: ComboWeights, blockers?: Blockers): number {
  let available = 0
  for (let idx = 0; idx < NUM_COMBOS; idx++) {
    if (blockers && (blockers[COMBO_HI[idx]!] || blockers[COMBO_LO[idx]!])) continue
    available++
  }
  if (available === 0) return 0
  return (comboCount(cw) / available) * 100
}

/** Total unblocked combos given a blocker set. */
export function availableComboCount(blockers?: Blockers): number {
  if (!blockers) return NUM_COMBOS
  let n = 0
  for (let idx = 0; idx < NUM_COMBOS; idx++) {
    if (!blockers[COMBO_HI[idx]!] && !blockers[COMBO_LO[idx]!]) n++
  }
  return n
}

/** Normalise so the largest weight is 1. Returns a new array. */
export function normaliseToMax(cw: ComboWeights): ComboWeights {
  let max = 0
  for (let i = 0; i < NUM_COMBOS; i++) if (cw[i]! > max) max = cw[i]!
  if (max <= 0) return new Float32Array(cw)
  const out = new Float32Array(NUM_COMBOS)
  for (let i = 0; i < NUM_COMBOS; i++) out[i] = cw[i]! / max
  return out
}

/** Scale so the weights sum to 1 (a probability distribution over combos). */
export function normaliseToSum(cw: ComboWeights): ComboWeights {
  const total = comboCount(cw)
  const out = new Float32Array(NUM_COMBOS)
  if (total <= 0) return out
  for (let i = 0; i < NUM_COMBOS; i++) out[i] = cw[i]! / total
  return out
}

/** Quantise to bytes for compact persistence (169 bytes per node snapshot). */
export function quantiseRange(r: RangeWeights): Uint8Array {
  const out = new Uint8Array(NUM_CLASSES)
  for (let i = 0; i < NUM_CLASSES; i++) out[i] = Math.round(Math.min(1, Math.max(0, r[i]!)) * 255)
  return out
}

export function dequantiseRange(q: Uint8Array): RangeWeights {
  const out = emptyRange()
  for (let i = 0; i < NUM_CLASSES; i++) out[i] = q[i]! / 255
  return out
}

/** Class names with non-zero weight, in canonical order. Handy for debugging. */
export function rangeToNames(r: RangeWeights, threshold = 0.001): string[] {
  const out: string[] = []
  for (let i = 0; i < NUM_CLASSES; i++) if (r[i]! > threshold) out.push(CLASS_INFO[i]!.name)
  return out
}

/** Compact human readable summary, e.g. "168 combos (12.7%)". */
export function describeRange(r: RangeWeights, blockers?: Blockers): string {
  const cw = expandToCombos(r, blockers)
  const n = comboCount(cw)
  return `${n.toFixed(n % 1 === 0 ? 0 : 1)} combos (${percentOfDeck(cw, blockers).toFixed(1)}%)`
}

export type { ClassIndex, ComboIndex }

/**
 * A range consisting of specific combos, e.g. after a villain shows a hand or
 * when the user wants "exactly AcKc". Weight defaults to 1 each.
 */
export function combosOfCards(specs: readonly (readonly [Card, Card])[], weight = 1): ComboWeights {
  const out = new Float32Array(NUM_COMBOS)
  for (const [a, b] of specs) {
    const hi = a > b ? a : b
    const lo = a > b ? b : a
    out[((hi * (hi - 1)) >> 1) + lo] = weight
  }
  return out
}
