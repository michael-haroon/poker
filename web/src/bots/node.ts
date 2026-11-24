/**
 * The information a bot decides on: everything public, plus its own two cards
 * (passed separately as a combo index). Nothing here reveals another player's
 * holding, which is what makes a bot's decision function safe to replay from
 * hero's point of view when reconstructing its range.
 */

import type { Card } from '../engine/cards'
import type { PosGroup, Position } from '../engine/positions'
import { posGroupOf } from '../engine/positions'
import { legalActions } from '../engine/state/hand'
import { seatAt, type HandState, type LegalActions, type Street } from '../engine/state/types'

export type PotType = 'limped' | 'srp' | '3bet' | '4bet+'

export interface DecisionNode {
  street: Street
  position: Position
  posGroup: PosGroup
  /** Acts last among the players still to act on this street. */
  inPosition: boolean
  playersInHand: number
  /** Preflop: how many players limped ahead of this seat. */
  limpers: number
  /** Preflop: 0 unopened, 1 facing an open, 2 facing a 3-bet, and so on. */
  raisesBefore: number
  /** Preflop: callers between the last raiser and this seat, for squeezes. */
  callersAfterRaise: number
  /** Chips needed to call. */
  facingBet: number
  /** Total pot including everything committed this street. */
  pot: number
  stack: number
  committed: number
  currentBet: number
  minRaiseTo: number
  maxRaiseTo: number
  potType: PotType
  /** Made the last aggressive action, so a continuation bet is theirs to make. */
  wasAggressor: boolean
  /** Bet on the previous street, which is what makes this street a barrel. */
  betPreviousStreet: boolean
  /** True when someone else took the betting lead on a previous street. */
  facingPreviousAggressor: boolean
  /**
   * Postflop: at least one player has acted before this seat on this street and
   * every one of them checked. The spot a stabber bets into.
   */
  checkedAround: boolean
  /** Postflop: nobody bet the previous postflop street (the flop for a turn decision). */
  prevStreetCheckedThrough: boolean
  board: readonly Card[]
  spr: number
  bb: number
  legal: LegalActions
}

// ---------------------------------------------------------------------------
// Building a node from hand state
// ---------------------------------------------------------------------------

/**
 * Derive the decision node for the seat currently to act. Everything here comes
 * from public state, so hero can build the identical node when reconstructing a
 * villain's range.
 */
export function buildNode(state: HandState, seatIndex?: number): DecisionNode {
  const seat = seatIndex ?? state.actingSeat
  if (seat === null || seat === undefined) throw new Error('no seat to act')
  const s = seatAt(state, seat)
  const legal = legalActions(state)

  const preflopActions = state.history.filter((h) => h.street === 'preflop')
  const raisesBefore = preflopActions.filter(
    (h) => h.action.type === 'bet' || h.action.type === 'raise',
  ).length

  // Limpers: preflop calls made while nobody had raised.
  let limpers = 0
  let seenRaise = false
  for (const h of preflopActions) {
    if (h.action.type === 'bet' || h.action.type === 'raise') seenRaise = true
    else if (h.action.type === 'call' && !seenRaise) limpers++
  }

  // Callers between the last raise and now, which is what makes a squeeze.
  let callersAfterRaise = 0
  for (let i = preflopActions.length - 1; i >= 0; i--) {
    const h = preflopActions[i]!
    if (h.action.type === 'bet' || h.action.type === 'raise') break
    if (h.action.type === 'call') callersAfterRaise++
  }

  const potType: PotType =
    raisesBefore === 0 ? 'limped' : raisesBefore === 1 ? 'srp' : raisesBefore === 2 ? '3bet' : '4bet+'

  // Aggression history. The previous street is the one before the current.
  const streets: Street[] = ['preflop', 'flop', 'turn', 'river']
  const currentIdx = streets.indexOf(state.street)
  const previousStreet = currentIdx > 0 ? streets[currentIdx - 1] : null

  let lastAggressorPrevious: number | null = null
  let betPreviousStreet = false
  if (previousStreet) {
    for (const h of state.history) {
      if (h.street !== previousStreet) continue
      if (h.action.type === 'bet' || h.action.type === 'raise') {
        lastAggressorPrevious = h.seat
        if (h.seat === seat) betPreviousStreet = true
      }
    }
    // Nobody bet the previous street: carry the lead back further, since a
    // preflop raiser is still "the aggressor" on a checked-through flop.
    if (lastAggressorPrevious === null) {
      for (const h of state.history) {
        if (h.action.type === 'bet' || h.action.type === 'raise') lastAggressorPrevious = h.seat
      }
    }
  }

  const wasAggressor = lastAggressorPrevious === seat

  // Checked to: everyone who has acted on this street so far checked.
  let checkedAround = false
  let prevStreetCheckedThrough = false
  if (state.street !== 'preflop') {
    const thisStreet = state.history.filter((h) => h.street === state.street)
    checkedAround = thisStreet.length > 0 && thisStreet.every((h) => h.action.type === 'check')
    if (previousStreet && previousStreet !== 'preflop') {
      prevStreetCheckedThrough = !state.history.some(
        (h) =>
          h.street === previousStreet &&
          (h.action.type === 'bet' || h.action.type === 'raise' || h.action.type === 'allin'),
      )
    }
  }
  const facingPreviousAggressor = lastAggressorPrevious !== null && lastAggressorPrevious !== seat

  return {
    street: state.street,
    position: s.position,
    posGroup: posGroupOf(s.position),
    inPosition: isLastToAct(state, seat),
    playersInHand: state.seats.filter((x) => x.status === 'active' || x.status === 'allin').length,
    limpers,
    raisesBefore,
    callersAfterRaise,
    facingBet: Math.max(0, state.currentBet - s.committed),
    pot: state.pot,
    stack: s.stack,
    committed: s.committed,
    currentBet: state.currentBet,
    minRaiseTo: legal.minRaiseTo,
    maxRaiseTo: legal.maxRaiseTo,
    potType,
    wasAggressor,
    betPreviousStreet,
    facingPreviousAggressor,
    checkedAround,
    prevStreetCheckedThrough,
    board: state.board,
    spr: state.pot > 0 ? s.stack / state.pot : Infinity,
    bb: state.config.bb,
    legal,
  }
}

/**
 * Is this seat last to act among those still in the hand? Postflop that is the
 * seat closest to the button; preflop the blinds act last.
 */
function isLastToAct(state: HandState, seat: number): boolean {
  const n = state.seats.length
  const contenders: number[] = []
  for (let i = 0; i < n; i++) {
    const s = state.seats[i]!
    if (s.status === 'active' || s.status === 'allin') contenders.push(i)
  }
  if (contenders.length <= 1) return true

  // Acting order for the street, then the last contender in it.
  const start =
    state.street === 'preflop'
      ? (state.buttonSeat + 3) % n // roughly under the gun; only the order matters
      : (state.buttonSeat + 1) % n
  let last = -1
  for (let i = 0; i < n; i++) {
    const idx = (start + i) % n
    if (contenders.includes(idx)) last = idx
  }
  return last === seat
}
