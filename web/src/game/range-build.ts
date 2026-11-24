/**
 * The range builder's hand loop.
 *
 * A checkpoint is a moment where the user must commit a read. One opens at each
 * of hero's decisions, for every opponent who has acted since the last one. Once
 * hero is out of the hand (folded or all in) one opens after each opponent
 * action instead, for that opponent alone, so the reading carries on to the end.
 *
 * Each read is stored next to two snapshots taken at the same instant: the
 * villain's exact tracked range, and the "assume nothing" population range. None
 * of that is shown until the hand is over, because grading a read mid-hand would
 * hand the user the answer to the next one.
 *
 * Pure: no React, no timers. The store drives it.
 */

import type { Card } from '../engine/cards'
import { comboIndex, classOfCombo } from '../engine/hand-classes'
import {
  blockersFrom,
  collapseToClasses,
  emptyRange,
  normaliseToMax,
  type ComboWeights,
  type RangeWeights,
} from '../engine/range'
import type { Action, Street } from '../engine/state/types'
import { PopulationTrackers } from '../bots/population'
import type { Archetype } from '../bots/profile'
import type { RangeAccuracy } from '../scoring/range-accuracy'
import type { HandController } from './session'
import { lineOf } from './hud'

export interface Read {
  seat: number
  painted: RangeWeights
  truth: ComboWeights
  baseline: ComboWeights
  posterior: Record<Archetype, number> | null
}

export interface Checkpoint {
  id: number
  street: Street
  board: readonly Card[]
  trigger: 'heroTurn' | 'afterAction'
  /** Each required seat's line so far, at the moment the checkpoint opened. */
  lines: Record<number, string>
  reads: Read[]
}

export interface OpenCheckpoint {
  id: number
  street: Street
  board: readonly Card[]
  trigger: 'heroTurn' | 'afterAction'
  lines: Record<number, string>
  required: number[]
  locked: Set<number>
  truth: Map<number, ComboWeights>
  baseline: Map<number, ComboWeights>
  posterior: Map<number, Record<Archetype, number> | null>
}

export interface ScoredRead extends Read {
  accuracy: RangeAccuracy
  baselineAccuracy: RangeAccuracy
  /** Class index of what they actually held, or null if unknown. */
  heldClass: number | null
  /** Did the user's painted range include the hand they really had? */
  heldInRange: boolean | null
}

export interface ScoredCheckpoint extends Omit<Checkpoint, 'reads'> {
  reads: ScoredRead[]
}

export type StepResult = 'reading' | 'heroTurn' | 'acted' | 'complete'

export interface RangeScorer {
  rangeAccuracy(
    user: RangeWeights,
    truth: ComboWeights,
    blockers: Uint8Array,
    opts: { heroCards?: readonly [Card, Card]; board?: readonly Card[] },
  ): RangeAccuracy | Promise<RangeAccuracy>
}

export class RangeBuildHand {
  readonly controller: HandController
  readonly population: PopulationTrackers
  readonly checkpoints: Checkpoint[] = []
  open: OpenCheckpoint | null = null
  /** The user's current read per seat. Carries forward between checkpoints. */
  readonly drafts = new Map<number, RangeWeights>()
  /** Opponents who have acted, without folding, since the last checkpoint closed. */
  private actedSince = new Set<number>()
  /** Node counter at which hero's reads were last taken, so one decision opens one checkpoint. */
  private readAtNode = -1
  private nextId = 0

  constructor(controller: HandController) {
    this.controller = controller
    const villains = controller.state.seats
      .filter((s) => s.status !== 'out' && !controller.session.isHero(s.seatIndex))
      .map((s) => s.seatIndex)
    this.population = new PopulationTrackers(villains, controller.heroCards())
    controller.observers.push(this.population)
    for (const v of villains) this.drafts.set(v, emptyRange())
  }

  get heroSeat(): number {
    return this.controller.session.heroSeat
  }

  /** Hero can no longer act: folded, or all in. Reads then follow every action. */
  get heroObserving(): boolean {
    const h = this.controller.state.seats[this.heroSeat]!
    return h.status !== 'active' || h.stack <= 0
  }

  /** Opponents still contesting the pot. */
  liveOpponents(): number[] {
    return this.controller.state.seats
      .filter((s) => !s.isHero && (s.status === 'active' || s.status === 'allin'))
      .map((s) => s.seatIndex)
  }

  step(): StepResult {
    if (this.open) return 'reading'
    const c = this.controller
    if (c.isComplete) return 'complete'

    if (c.heroToAct) {
      if (this.readAtNode !== c.state.nodeCounter) {
        this.readAtNode = c.state.nodeCounter
        if (this.openCheckpoint('heroTurn')) return 'reading'
      }
      return 'heroTurn'
    }

    if (!c.advanceOne()) return c.isComplete ? 'complete' : this.step()
    const last = c.state.history[c.state.history.length - 1]
    if (last && !c.session.isHero(last.seat)) {
      if (last.action.type === 'fold') this.actedSince.delete(last.seat)
      else if (last.action.type !== 'post') this.actedSince.add(last.seat)
    }
    // Once the hand is over the cards are face up, so there is nothing to read.
    if (!c.isComplete && this.heroObserving && this.actedSince.size > 0) {
      this.openCheckpoint('afterAction')
      return 'reading'
    }
    return c.isComplete ? 'complete' : 'acted'
  }

  heroAct(action: Action): void {
    if (this.open) throw new Error('lock in your reads before acting')
    this.controller.heroAct(action)
  }

  setDraft(seat: number, r: RangeWeights): void {
    this.drafts.set(seat, r)
  }

  /** Commit the draft for one required seat. Returns true when that closed the checkpoint. */
  lock(seat: number): boolean {
    const o = this.open
    if (!o || !o.required.includes(seat)) return false
    o.locked.add(seat)
    if (o.required.every((s) => o.locked.has(s))) {
      this.close()
      return true
    }
    return false
  }

  private openCheckpoint(trigger: 'heroTurn' | 'afterAction'): boolean {
    const live = new Set(this.liveOpponents())
    const required = [...this.actedSince].filter((s) => live.has(s)).sort((a, b) => a - b)
    if (required.length === 0) return false
    const state = this.controller.state
    const truth = new Map<number, ComboWeights>()
    const baseline = new Map<number, ComboWeights>()
    const posterior = new Map<number, Record<Archetype, number> | null>()
    const lines: Record<number, string> = {}
    for (const s of required) {
      const t = this.controller.trackers.get(s)
      truth.set(s, t ? new Float32Array(t.weights) : new Float32Array(1326))
      baseline.set(s, this.population.weights(s) ?? new Float32Array(1326))
      posterior.set(s, this.population.posterior(s))
      lines[s] = lineOf(state.history, s)
    }
    this.open = {
      id: this.nextId++,
      street: state.street,
      board: [...state.board],
      trigger,
      lines,
      required,
      locked: new Set(),
      truth,
      baseline,
      posterior,
    }
    return true
  }

  private close(): void {
    const o = this.open!
    this.checkpoints.push({
      id: o.id,
      street: o.street,
      board: o.board,
      trigger: o.trigger,
      lines: o.lines,
      reads: o.required.map((seat) => ({
        seat,
        painted: new Float32Array(this.drafts.get(seat) ?? emptyRange()),
        truth: o.truth.get(seat)!,
        baseline: o.baseline.get(seat)!,
        posterior: o.posterior.get(seat) ?? null,
      })),
    })
    this.open = null
    this.actedSince.clear()
  }

  /** Grade every read once the hand is over. */
  async score(scorer: RangeScorer): Promise<ScoredCheckpoint[]> {
    if (!this.controller.isComplete) throw new Error('reads are graded only after the hand')
    const heroCards = this.controller.heroCards()
    const hero2 = heroCards && heroCards.length === 2 ? ([heroCards[0]!, heroCards[1]!] as const) : undefined
    const out: ScoredCheckpoint[] = []
    for (const cp of this.checkpoints) {
      const blockers = blockersFrom(heroCards, cp.board)
      const reads: ScoredRead[] = []
      for (const r of cp.reads) {
        const opts = { heroCards: hero2, board: [...cp.board] }
        const accuracy = await scorer.rangeAccuracy(r.painted, r.truth, blockers, opts)
        const baselineRange = collapseToClasses(normaliseToMax(r.baseline), blockers)
        const baselineAccuracy = await scorer.rangeAccuracy(baselineRange, r.truth, blockers, opts)
        const held = this.controller.state.seats[r.seat]?.holeCards
        const heldClass = held ? classOfCombo(comboIndex(held[0], held[1])) : null
        reads.push({
          ...r,
          accuracy,
          baselineAccuracy,
          heldClass,
          heldInRange: heldClass === null ? null : r.painted[heldClass]! > 0,
        })
      }
      out.push({ ...cp, reads })
    }
    return out
  }
}
