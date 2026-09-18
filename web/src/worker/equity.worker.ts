/**
 * Equity and scoring worker.
 *
 * Exact flop enumeration is about 1.1 million hand evaluations and range scoring
 * touches all 1326 combos, so both live off the main thread. The engine is pure
 * TypeScript with no DOM or Node dependencies precisely so it can run here
 * unchanged.
 */

import * as Comlink from 'comlink'
import type { Card } from '../engine/cards'
import { equityMultiway, equityVsRange, type EquityOptions } from '../engine/equity'
import type { Blockers, ComboWeights, RangeWeights } from '../engine/range'
import type { Action, HandState } from '../engine/state/types'
import { scoreDecision, type ScoreOptions, type ScoredDecision, type VillainModel } from '../scoring/action-ev'
import { scoreRange, type RangeAccuracy } from '../scoring/range-accuracy'

const api = {
  score(
    state: HandState,
    villains: VillainModel[],
    chosen: Action | null,
    opts?: ScoreOptions,
  ): ScoredDecision {
    return scoreDecision(state, villains, chosen, opts)
  },

  rangeAccuracy(
    userRange: RangeWeights,
    trueRange: ComboWeights,
    blockers: Blockers,
    opts?: { heroCards?: readonly [Card, Card]; board?: readonly Card[] },
  ): RangeAccuracy {
    return scoreRange(userRange, trueRange, blockers, opts)
  },

  equity(hero: [Card, Card], villain: ComboWeights, board: Card[], opts?: EquityOptions) {
    return equityVsRange(hero, villain, board, opts)
  },

  equityMulti(hero: [Card, Card], villains: ComboWeights[], board: Card[], opts?: EquityOptions) {
    return equityMultiway(hero, villains, board, opts)
  },

  /** Touch the hot paths so the first real call is not the one that pays for JIT. */
  warmUp(): boolean {
    const hero: [Card, Card] = [51, 47]
    const range = new Float32Array(1326).fill(1)
    equityVsRange(hero, range, [0, 5, 9], { trials: 2000, fast: true })
    return true
  },
}

export type EquityWorkerApi = typeof api

Comlink.expose(api)
