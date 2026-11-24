/**
 * The "assume nothing" read.
 *
 * If all you know about an opponent is that they are a random player from this
 * pool, the correct range is not one average profile's range. It is a mixture:
 * every archetype's range weighted by how likely that archetype was to take the
 * line you have seen. Each archetype gets its own exact tracker, and the mixing
 * weights are the archetypes' likelihoods of the observed actions times their
 * share of the pool. That is the posterior over types, and it falls out of the
 * same bookkeeping the true tracker does.
 *
 * The range builder grades your read against the truth and against this. Beating
 * the truth score is the skill; beating this one is proof the read was worth
 * making.
 */

import type { Card } from '../engine/cards'
import { NUM_COMBOS } from '../engine/hand-classes'
import type { Action } from '../engine/state/types'
import { ARCHETYPE_PRESETS } from './archetypes'
import { DEFAULT_LINEUP } from './jitter'
import type { Mode } from './modes'
import type { DecisionNode } from './node'
import { ARCHETYPES, cloneProfile, type Archetype, type Profile } from './profile'
import { RangeTracker } from './range-tracker'

/** Each archetype's share of a typical live table, from the default lineup. */
export const POPULATION_PRIOR: Readonly<Record<Archetype, number>> = (() => {
  const total = DEFAULT_LINEUP.reduce((s, l) => s + l.count, 0)
  const out = {} as Record<Archetype, number>
  for (const a of ARCHETYPES) out[a] = (DEFAULT_LINEUP.find((l) => l.archetype === a)?.count ?? 0) / total
  return out
})()

/** An archetype's preset with no jitter and no traits: the textbook version of the type. */
export function presetProfile(a: Archetype): Profile {
  return cloneProfile({ ...ARCHETYPE_PRESETS[a], id: `pop-${a}`, name: `Typical ${a}`, avatarSeed: 0 } as Profile)
}

const sum = (w: ArrayLike<number>): number => {
  let s = 0
  for (let i = 0; i < w.length; i++) s += w[i]!
  return s
}

class SeatMixture {
  private trackers: { a: Archetype; t: RangeTracker; ruledOut: boolean }[]

  constructor(seatIndex: number, heroCards: readonly Card[] | null) {
    this.trackers = ARCHETYPES.filter((a) => POPULATION_PRIOR[a] > 0).map((a) => ({
      a,
      t: new RangeTracker(seatIndex, presetProfile(a), heroCards),
      ruledOut: false,
    }))
  }

  onBoard(cards: readonly Card[]): void {
    for (const x of this.trackers) x.t.onBoard(cards)
  }

  observe(action: Action, node: DecisionNode, nodeId: number): void {
    for (const x of this.trackers) {
      const before = sum(x.t.weights)
      x.t.observe(action, node, 'steady', nodeId)
      const after = sum(x.t.weights)
      // Every factor is a probability, so the total can only fall. If it rose,
      // the tracker hit its safety valve because this type could not have taken
      // the action at all: that type is ruled out.
      if (before <= 0 || after <= 0 || after > before * (1 + 1e-6)) x.ruledOut = true
    }
  }

  /**
   * log P(type) + log P(everything seen | type). Every tracker starts from the same
   * flat weights, so the surviving total weight is the likelihood up to a shared
   * constant. Board cards count too: they remove combos, and a type whose range
   * the board blocks more is genuinely less likely.
   */
  private logL(x: { a: Archetype; t: RangeTracker; ruledOut: boolean }): number {
    if (x.ruledOut) return -Infinity
    const s = sum(x.t.weights)
    return s > 0 ? Math.log(POPULATION_PRIOR[x.a]) + Math.log(s) : -Infinity
  }

  /** Posterior share of each archetype given the line so far. */
  posterior(): Record<Archetype, number> {
    const out = Object.fromEntries(ARCHETYPES.map((a) => [a, 0])) as Record<Archetype, number>
    const scored = this.trackers.map((x) => ({ a: x.a, logL: this.logL(x) }))
    const finite = scored.filter((x) => Number.isFinite(x.logL))
    // If every type was ruled out, fall back to the prior rather than nothing.
    const pool = finite.length > 0 ? finite : scored.map((x) => ({ a: x.a, logL: Math.log(POPULATION_PRIOR[x.a]) }))
    const max = Math.max(...pool.map((x) => x.logL))
    let z = 0
    for (const x of pool) z += Math.exp(x.logL - max)
    for (const x of pool) out[x.a] = Math.exp(x.logL - max) / z
    return out
  }

  /** Mixture combo weights, normalised to sum to 1. */
  weights(): Float32Array {
    const post = this.posterior()
    const out = new Float32Array(NUM_COMBOS)
    for (const x of this.trackers) {
      const share = post[x.a]
      if (share <= 0) continue
      const w = x.t.weights
      const s = sum(w)
      if (s <= 0) continue
      for (let i = 0; i < NUM_COMBOS; i++) out[i] += (share * w[i]!) / s
    }
    return out
  }
}

/** One mixture per villain, fed the same actions as the true trackers. */
export class PopulationTrackers {
  private bySeat = new Map<number, SeatMixture>()

  constructor(seats: readonly number[], heroCards: readonly Card[] | null) {
    for (const s of seats) this.bySeat.set(s, new SeatMixture(s, heroCards))
  }

  onBoard(cards: readonly Card[]): void {
    for (const m of this.bySeat.values()) m.onBoard(cards)
  }

  observe(seatIndex: number, action: Action, node: DecisionNode, _mode: Mode, nodeId: number): void {
    this.bySeat.get(seatIndex)?.observe(action, node, nodeId)
  }

  weights(seatIndex: number): Float32Array | null {
    return this.bySeat.get(seatIndex)?.weights() ?? null
  }

  posterior(seatIndex: number): Record<Archetype, number> | null {
    return this.bySeat.get(seatIndex)?.posterior() ?? null
  }
}
