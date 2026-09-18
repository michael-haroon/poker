/**
 * Bet sizing: turning a profile's SizeDist into concrete dollar targets.
 *
 * Two things matter here.
 *
 * Sizes must be legal and must be round numbers. A bot that raises to $37 reads
 * as a solver; one that raises to $35 reads as a person.
 *
 * Duplicate targets must be merged. Rounding and clamping can collapse two
 * options onto the same dollar amount, and if that happens the range tracker
 * would read only one of them and understate the probability of the observed
 * action, quietly corrupting every range it reports.
 */

import { roundToChips } from '../engine/money'
import type { SizeDist } from './profile'
import { BUCKET_STRENGTH } from './profile'
import type { Bucket } from '../engine/board'
import type { DecisionNode } from './node'

export interface SizedOption {
  /** Total this seat will have committed on this street. */
  to: number
  p: number
}

/**
 * Concrete, legal, deduplicated size options.
 *
 * `strength` in 0..1 drives the sizing tell: with sizeTell at 0 the size carries
 * no information about the hand, and at 1 the biggest option is heavily favoured
 * by strong hands. Many live players have a real tell here, so it is a per-player
 * parameter rather than a constant.
 */
export function sizeOptions(
  dist: SizeDist,
  node: DecisionNode,
  opts: {
    strength: number
    sizeTell: number
    sizingMult?: number
    /** Preflop only: number of limpers, for the 5bb + 2bb per limper rule. */
    limpers?: number
    /** Preflop only: size is a multiple of the current bet rather than the blind. */
    multipleOfCurrentBet?: boolean
  },
): SizedOption[] {
  const { strength, sizeTell } = opts
  const sizingMult = opts.sizingMult ?? 1
  const toCall = Math.max(0, node.currentBet - node.committed)
  const potAfterCall = node.pot + toCall

  const raw: SizedOption[] = []
  const values = dist.options.map((o) => o.v)
  const meanV = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length)
  const spreadV = Math.max(1e-6, Math.max(...values) - Math.min(...values))

  for (const o of dist.options) {
    let to: number
    if (dist.kind === 'pot-fraction') {
      to = node.currentBet + o.v * potAfterCall * sizingMult
    } else if (opts.multipleOfCurrentBet) {
      to = node.currentBet * o.v * sizingMult
    } else {
      // An open or an isolation raise: 5bb plus 2bb per limper is the live rule.
      to = (o.v + 2 * (opts.limpers ?? 0)) * node.bb * sizingMult
    }
    to = roundToChips(to)
    to = Math.max(node.minRaiseTo, Math.min(node.maxRaiseTo, to))

    // Sizing tell: shift mass toward the larger options as the hand gets
    // stronger, and toward smaller ones as it gets weaker.
    const tellExponent = sizeTell * 2.4 * ((o.v - meanV) / spreadV) * (strength - 0.5) * 2
    raw.push({ to, p: o.p * Math.exp(tellExponent) })
  }

  // Merge options that landed on the same dollar amount.
  const merged = new Map<number, number>()
  for (const o of raw) merged.set(o.to, (merged.get(o.to) ?? 0) + o.p)

  let total = 0
  for (const p of merged.values()) total += p
  if (total <= 0) return [{ to: Math.max(node.minRaiseTo, Math.min(node.maxRaiseTo, node.minRaiseTo)), p: 1 }]

  const out: SizedOption[] = []
  for (const [to, p] of merged) out.push({ to, p: p / total })
  out.sort((a, b) => a.to - b.to)
  return out
}

/** Per-bucket multiplier on the probability of raising when facing a bet. */
export const RAISE_WEIGHT: Readonly<Record<Bucket, number>> = {
  air: 0.18,
  weakDraw: 0.25,
  strongDraw: 1.25,
  weakPair: 0.12,
  midPair: 0.18,
  topPair: 0.45,
  overpair: 0.95,
  twoPairPlus: 1.7,
  nuts: 2.3,
}

/**
 * Per-bucket multiplier on continuation betting as the previous street's
 * aggressor. Flatter than RAISE_WEIGHT because a continuation bet is largely a
 * function of having taken the betting lead, not of the hand.
 */
export const CBET_SHAPE: Readonly<Record<Bucket, number>> = {
  air: 0.85,
  weakDraw: 0.9,
  strongDraw: 1.15,
  weakPair: 0.7,
  midPair: 0.85,
  topPair: 1.15,
  overpair: 1.2,
  twoPairPlus: 1.2,
  nuts: 1.1,
}

/** Donk betting is rare and, when it happens, usually means something. */
export const DONK_SHAPE: Readonly<Record<Bucket, number>> = {
  air: 0.5,
  weakDraw: 0.7,
  strongDraw: 1.3,
  weakPair: 0.6,
  midPair: 0.8,
  topPair: 1.2,
  overpair: 1.3,
  twoPairPlus: 1.5,
  nuts: 1.4,
}

export const bucketStrength = (b: Bucket): number => BUCKET_STRENGTH[b]
