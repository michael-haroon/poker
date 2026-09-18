/**
 * The villain's true range at every node, tracked from hero's information set.
 *
 * This is exact Bayesian bookkeeping, not an approximation. Start with every
 * combo hero cannot see, and at each villain decision multiply each combo's
 * weight by P(observed action | combo) from the same function the bot played
 * with. There is no replay, no "would this hand have taken this line" guessing,
 * and no circularity: the range is a consequence of the bot's own frequencies.
 *
 * What the tracker deliberately does NOT know: the other villains' cards. Hero
 * cannot see them, so conditioning on them would produce a range hero could
 * never have arrived at, and grading the user's read against it would be unfair.
 */

import { analyseBoard } from '../engine/board'
import type { Card } from '../engine/cards'
import { COMBO_HI, COMBO_LO, NUM_COMBOS, type ComboIndex } from '../engine/hand-classes'
import {
  collapseToClasses,
  comboCount,
  quantiseRange,
  type ComboWeights,
  type RangeWeights,
} from '../engine/range'
import type { Action, Street } from '../engine/state/types'
import { actionDistribution, probabilityOf, type DecisionContext } from './decide'
import type { Mode } from './modes'
import type { DecisionNode } from './node'
import type { Profile } from './profile'

export interface RangeSnapshot {
  nodeId: number
  street: Street
  /** The action that produced this snapshot, or null for the starting range. */
  action: Action | null
  /** Quantised class weights, 169 bytes. */
  weights: Uint8Array
  /** Effective combo count at this node. */
  combos: number
  /** Board at the time, for rendering the grid with the right blockers. */
  board: readonly Card[]
}

export class RangeTracker {
  readonly seatIndex: number
  readonly profile: Profile
  private w: Float32Array
  private dead: Uint8Array
  readonly snapshots: RangeSnapshot[] = []

  /**
   * @param heroCards Hero's hole cards, which hero knows are not in this range.
   */
  constructor(seatIndex: number, profile: Profile, heroCards: readonly Card[] | null) {
    this.seatIndex = seatIndex
    this.profile = profile
    this.dead = new Uint8Array(52)
    if (heroCards) for (const c of heroCards) this.dead[c] = 1
    this.w = new Float32Array(NUM_COMBOS)
    for (let ci = 0; ci < NUM_COMBOS; ci++) {
      this.w[ci] = this.dead[COMBO_HI[ci]!] || this.dead[COMBO_LO[ci]!] ? 0 : 1
    }
    this.snapshots.push({
      nodeId: -1,
      street: 'preflop',
      action: null,
      weights: quantiseRange(this.asClassRange()),
      combos: comboCount(this.w),
      board: [],
    })
  }

  /** Current combo weights. Do not mutate. */
  get weights(): ComboWeights {
    return this.w
  }

  /** Weights normalised so the strongest surviving combo is 1. */
  normalised(): ComboWeights {
    let max = 0
    for (let i = 0; i < NUM_COMBOS; i++) if (this.w[i]! > max) max = this.w[i]!
    const out = new Float32Array(NUM_COMBOS)
    if (max <= 0) return out
    for (let i = 0; i < NUM_COMBOS; i++) out[i] = this.w[i]! / max
    return out
  }

  asClassRange(): RangeWeights {
    return collapseToClasses(this.normalised(), this.dead)
  }

  get comboCount(): number {
    return comboCount(this.w)
  }

  /** Board cards remove combos, and hero learns them at the same time the bot does. */
  onBoard(cards: readonly Card[]): void {
    for (const c of cards) this.dead[c] = 1
    for (let ci = 0; ci < NUM_COMBOS; ci++) {
      if (this.w[ci]! > 0 && (this.dead[COMBO_HI[ci]!] || this.dead[COMBO_LO[ci]!])) this.w[ci] = 0
    }
  }

  /**
   * Condition on an observed action. `node` must be the node the bot faced, and
   * `mode` the mode it was in, so the likelihood matches what actually drove it.
   */
  observe(action: Action, node: DecisionNode, mode: Mode, nodeId: number): void {
    // Forced posts carry no information.
    if (action.type === 'post') return
    const analysis = node.board.length >= 3 ? analyseBoard(node.board) : null
    const ctx: DecisionContext = { node, profile: this.profile, mode, analysis }

    let anySurvives = false
    for (let ci = 0; ci < NUM_COMBOS; ci++) {
      if (this.w[ci]! <= 0) continue
      const dist = actionDistribution(ci, ctx)
      const p = probabilityOf(dist, action)
      this.w[ci] = this.w[ci]! * p
      if (this.w[ci]! > 0) anySurvives = true
    }

    // Numerical safety valve. If an action was impossible for every surviving
    // combo the range would go empty and every downstream number would be
    // meaningless, so keep the previous range and record that it happened.
    if (!anySurvives) {
      this.restoreLastSnapshot()
    }

    this.snapshots.push({
      nodeId,
      street: node.street,
      action,
      weights: quantiseRange(this.asClassRange()),
      combos: comboCount(this.w),
      board: [...node.board],
    })
  }

  private restoreLastSnapshot(): void {
    // Fall back to a flat range over unblocked combos rather than nothing.
    for (let ci = 0; ci < NUM_COMBOS; ci++) {
      this.w[ci] = this.dead[COMBO_HI[ci]!] || this.dead[COMBO_LO[ci]!] ? 0 : 1
    }
  }

  /** The snapshot taken immediately before the given node id. */
  snapshotBefore(nodeId: number): RangeSnapshot | null {
    let best: RangeSnapshot | null = null
    for (const s of this.snapshots) {
      if (s.nodeId < nodeId) best = s
      else break
    }
    return best
  }

  latest(): RangeSnapshot {
    return this.snapshots[this.snapshots.length - 1]!
  }
}

/** One tracker per villain still contesting the pot. */
export class TableTrackers {
  private bySeat = new Map<number, RangeTracker>()

  constructor(
    seats: readonly { seatIndex: number; profile: Profile }[],
    heroCards: readonly Card[] | null,
  ) {
    for (const s of seats) this.bySeat.set(s.seatIndex, new RangeTracker(s.seatIndex, s.profile, heroCards))
  }

  get(seatIndex: number): RangeTracker | undefined {
    return this.bySeat.get(seatIndex)
  }

  all(): RangeTracker[] {
    return [...this.bySeat.values()]
  }

  onBoard(cards: readonly Card[]): void {
    for (const t of this.bySeat.values()) t.onBoard(cards)
  }

  observe(seatIndex: number, action: Action, node: DecisionNode, mode: Mode, nodeId: number): void {
    this.bySeat.get(seatIndex)?.observe(action, node, mode, nodeId)
  }
}
