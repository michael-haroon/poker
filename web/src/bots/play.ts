/**
 * Playing a hand: sample an action for the bot whose turn it is.
 *
 * The bot's own two cards are the only private input. Everything else comes from
 * buildNode, so hero can reconstruct the same distribution afterwards.
 */

import { comboIndex } from '../engine/hand-classes'
import type { Rng } from '../engine/rng'
import { seatAt, type Action, type HandState } from '../engine/state/types'
import { actionDistribution, makeContext, sampleAction, type ActionDist } from './decide'
import type { Mode } from './modes'
import { buildNode, type DecisionNode } from './node'
import type { Profile } from './profile'

export interface BotDecision {
  action: Action
  dist: ActionDist
  node: DecisionNode
  /** The bot's own combo, for debugging and the dev inspector. */
  combo: number
}

export function decideForSeat(
  state: HandState,
  seatIndex: number,
  profile: Profile,
  mode: Mode,
  rng: Rng,
): BotDecision {
  const seat = seatAt(state, seatIndex)
  if (!seat.holeCards) throw new Error(`seat ${seatIndex} has no cards`)
  const combo = comboIndex(seat.holeCards[0], seat.holeCards[1])
  const node = buildNode(state, seatIndex)
  const ctx = makeContext(node, profile, mode)
  const dist = actionDistribution(combo, ctx)
  const action = sampleAction(dist, rng.next())
  return { action, dist, node, combo }
}
