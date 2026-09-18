/**
 * Preflop hand strength ordering and "top X% of hands" range construction.
 *
 * Two things matter here that are easy to get wrong.
 *
 * 1. "Top 20% of hands" is combo weighted. There are 1326 combos but only 169
 *    classes, and a class is worth 6, 4 or 12 of them. Ranking the 169 classes
 *    and taking the first 34 gives you the top 20% of *classes*, which is a
 *    different and wrong range. We accumulate combo counts to 20% of 1326.
 *
 * 2. Raw equity against random hands is a poor model of how real players choose
 *    hands. A station plays "any suited, any ace" and would take A3s over 66
 *    even though 66 has more equity; a reg plays close to a positional chart.
 *    So the ordering is equity plus an archetype-specific bias, which is what
 *    makes the bots' ranges feel like the player type rather than like a solver.
 */

import rankingData from '../data/hand-ranking.json'
import {
  NUM_CLASSES,
  NUM_COMBOS,
  CLASS_INFO,
  HAND_CLASSES,
  type ClassIndex,
} from './hand-classes'
import { emptyRange, type RangeWeights } from './range'

if (rankingData.classes.length !== NUM_CLASSES) {
  throw new Error('hand-ranking.json class count mismatch; re-run pnpm build:data')
}
for (let i = 0; i < NUM_CLASSES; i++) {
  if (rankingData.classes[i] !== HAND_CLASSES[i]) {
    throw new Error(
      `hand-ranking.json class order mismatch at ${i}: ${rankingData.classes[i]} vs ${HAND_CLASSES[i]}`,
    )
  }
}

/** equityVsRandom(classIndex, opponents 1..8) — from the Python Monte Carlo. */
export const EQUITY_VS_RANDOM: readonly Float32Array[] = rankingData.eqVs.map((row) =>
  Float32Array.from(row),
)

export function equityVsRandom(ci: ClassIndex, opponents = 1): number {
  const o = Math.min(8, Math.max(1, Math.round(opponents)))
  return EQUITY_VS_RANDOM[o - 1]![ci]!
}

/**
 * Hand-selection preferences, in equity-equivalent units (0.01 = one point of
 * equity). Positive values pull a hand feature up the ordering.
 */
export interface HandBias {
  /** Suited hands. Recreational players overrate this heavily. */
  suited?: number
  /** Connectedness, scaled 1 at gap 0 down to 0 at gap 4+. */
  connected?: number
  /** Any ace. The "any ace is playable" instinct. */
  ace?: number
  /** Pocket pairs. Set mining appeal. */
  pair?: number
  /** Both cards ten or better. */
  broadway?: number
  /** Scaled by the high card's rank, 0 at deuce to 1 at ace. */
  highCard?: number
  /** Offsuit non-pairs below broadway. Negative to drop trash faster. */
  offsuitTrash?: number
}

export const NO_BIAS: HandBias = {}

/** The score a player with these preferences assigns to a class. Higher = plays it sooner. */
export function biasedScore(ci: ClassIndex, opponents: number, bias: HandBias): number {
  const info = CLASS_INFO[ci]!
  let s = equityVsRandom(ci, opponents)
  if (bias.suited && info.kind === 'suited') s += bias.suited
  if (bias.pair && info.kind === 'pair') s += bias.pair
  if (bias.ace && info.hiRank === 12 && info.kind !== 'pair') s += bias.ace
  if (bias.connected && info.kind !== 'pair') {
    s += bias.connected * Math.max(0, 1 - (info.gap - 1) / 4)
  }
  if (bias.broadway && info.loRank >= 8 && info.kind !== 'pair') s += bias.broadway
  if (bias.highCard) s += bias.highCard * (info.hiRank / 12)
  if (bias.offsuitTrash && info.kind === 'offsuit' && info.loRank < 8 && info.hiRank < 12) {
    s += bias.offsuitTrash
  }
  return s
}

export interface OrderingOptions {
  /** Opponent count whose equity column to use. Default 1. */
  opponents?: number
  bias?: HandBias
}

/** Class indices sorted strongest first under the given preferences. */
export function classOrdering(opts: OrderingOptions = {}): ClassIndex[] {
  const opponents = opts.opponents ?? 1
  const bias = opts.bias ?? NO_BIAS
  const scores = new Float64Array(NUM_CLASSES)
  for (let i = 0; i < NUM_CLASSES; i++) scores[i] = biasedScore(i, opponents, bias)
  const order = Array.from({ length: NUM_CLASSES }, (_, i) => i)
  order.sort((a, b) => scores[b]! - scores[a]! || a - b)
  return order
}

/**
 * The top `percent` of all starting hands, combo weighted, as class weights.
 *
 * The class that straddles the cutoff gets a fractional weight equal to the
 * share of its combos that fit, which is what lets a bot's range boundary sit
 * smoothly between classes instead of jumping 12 combos at a time.
 */
export function topPercent(percent: number, opts: OrderingOptions = {}): RangeWeights {
  const out = emptyRange()
  if (percent <= 0) return out
  if (percent >= 100) return out.fill(1)
  const target = (percent / 100) * NUM_COMBOS
  let acc = 0
  for (const ci of classOrdering(opts)) {
    const n = CLASS_INFO[ci]!.comboCount
    if (acc + n <= target) {
      out[ci] = 1
      acc += n
    } else {
      const remaining = target - acc
      if (remaining > 0) out[ci] = remaining / n
      break
    }
  }
  return out
}

/**
 * Rank of a class as a fraction in (0, 1]: 0.05 means "in the top 5% of hands".
 * This is the number bot decision functions threshold against, so it must be
 * combo weighted for "plays 25% of hands" to mean what it says.
 */
export function percentileRank(opts: OrderingOptions = {}): Float32Array {
  const out = new Float32Array(NUM_CLASSES)
  let acc = 0
  for (const ci of classOrdering(opts)) {
    const n = CLASS_INFO[ci]!.comboCount
    // Midpoint of the class's slice, so the strongest class is not rank 0.
    out[ci] = (acc + n / 2) / NUM_COMBOS
    acc += n
  }
  return out
}

/** Cache of percentile tables, keyed by the bias/opponents signature. */
const rankCache = new Map<string, Float32Array>()

export function cachedPercentileRank(opts: OrderingOptions = {}): Float32Array {
  const key = JSON.stringify([opts.opponents ?? 1, opts.bias ?? {}])
  let v = rankCache.get(key)
  if (!v) {
    v = percentileRank(opts)
    rankCache.set(key, v)
  }
  return v
}

/** How many combos a class-weight range contains, ignoring blockers. */
export function nominalCombos(r: RangeWeights): number {
  let n = 0
  for (let i = 0; i < NUM_CLASSES; i++) n += r[i]! * CLASS_INFO[i]!.comboCount
  return n
}

/** The share of all 1326 combos a range covers, ignoring blockers. */
export function nominalPercent(r: RangeWeights): number {
  return (nominalCombos(r) / NUM_COMBOS) * 100
}
