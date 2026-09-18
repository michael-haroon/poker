/**
 * No-limit hold'em hand state. The state is treated as immutable: applyAction
 * returns a new state plus the events that occurred, and the UI renders whatever
 * snapshot the animation scheduler has released. That separation is what lets
 * "instant" speed skip every animation without the game logic knowing.
 */

import type { Card } from '../cards'
import type { Position } from '../positions'

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'complete'

export const BETTING_STREETS: readonly Street[] = ['preflop', 'flop', 'turn', 'river']

export type SeatStatus =
  /** in the hand and able to act */
  | 'active'
  /** folded this hand */
  | 'folded'
  /** all chips committed, still contesting the pot */
  | 'allin'
  /** not dealt into this hand (busted or sitting out) */
  | 'out'

export interface TableConfig {
  seats: 6 | 9
  sb: number
  bb: number
  /** Mandatory straddle from the first seat to act, if the game has one. */
  straddle?: number
  minBuyIn: number
  maxBuyIn: number
}

export interface SeatState {
  seatIndex: number
  playerId: string
  /** Chips behind, not counting anything committed this hand. */
  stack: number
  /** Committed on the current street. */
  committed: number
  /** Committed across the whole hand, which is what side pots are built from. */
  totalCommitted: number
  holeCards: readonly [Card, Card] | null
  status: SeatStatus
  /**
   * Has acted since the most recent aggressive action on this street. Reset for
   * everyone else whenever someone bets or raises, which is what makes the
   * big blind's option and re-opened action fall out for free.
   */
  hasActed: boolean
  isHero: boolean
  position: Position
}

export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin' | 'post'

export interface Action {
  type: ActionType
  /**
   * For bet and raise: the total this seat will have committed on this street
   * afterwards, not the increment. "Raise to $45" is `{type:'raise', to:45}`.
   */
  to?: number
}

export const fold = (): Action => ({ type: 'fold' })
export const check = (): Action => ({ type: 'check' })
export const call = (): Action => ({ type: 'call' })
export const bet = (to: number): Action => ({ type: 'bet', to })
export const raise = (to: number): Action => ({ type: 'raise', to })
export const allin = (): Action => ({ type: 'allin' })

/** A node is one decision point; ids are monotonic within a hand. */
export type NodeId = number

export interface ActionRecord {
  nodeId: NodeId
  street: Street
  seat: number
  position: Position
  action: Action
  /** Chips actually moved from the stack by this action. */
  amount: number
  /** Total this seat has committed on this street after the action. */
  committedAfter: number
  /** Total pot before the action, all streets included. */
  potBefore: number
  /** Amount this seat needed to call before acting; 0 when checking is legal. */
  facingBet: number
  /** How many players were still active before the action. */
  playersInHand: number
  allin: boolean
}

export interface SidePot {
  amount: number
  /** Seats eligible to win this pot. */
  eligible: readonly number[]
  /** Per-seat contribution cap that formed this pot. */
  cap: number
}

export interface Award {
  seat: number
  amount: number
  potIndex: number
  /** Evaluator score, or null when everyone else folded. */
  score: number | null
  description: string | null
}

export interface HandState {
  handId: string
  seed: number
  config: TableConfig
  buttonSeat: number
  seats: readonly SeatState[]
  board: readonly Card[]
  street: Street
  /** Everything wagered this hand, including chips still in front of players. */
  pot: number
  /** Populated at showdown. */
  pots: readonly SidePot[]
  actingSeat: number | null
  /** Seat of the last player to bet or raise on the current street. */
  lastAggressorSeat: number | null
  /** Highest total committed on this street. */
  currentBet: number
  /** Smallest legal total for a raise on this street. */
  minRaiseTo: number
  /** Size of the last bet or raise increment, which sets the min-raise. */
  lastRaiseSize: number
  history: readonly ActionRecord[]
  nodeCounter: number
  awards: readonly Award[]
  /** Remaining deck, in deal order. */
  deck: readonly Card[]
  deckIndex: number
}

export type HandEvent =
  | { t: 'hand-start'; handId: string; buttonSeat: number }
  | { t: 'post'; seat: number; amount: number; kind: 'sb' | 'bb' | 'straddle' }
  | { t: 'deal-hole'; seat: number; cards: readonly [Card, Card] | null }
  | { t: 'act'; seat: number; action: Action; amount: number; allin: boolean }
  | { t: 'collect'; street: Street; pot: number }
  | { t: 'board'; street: Street; cards: readonly Card[] }
  | { t: 'reveal'; seat: number; cards: readonly [Card, Card]; score: number; description: string }
  | { t: 'award'; seat: number; amount: number; potIndex: number }
  | { t: 'return-uncalled'; seat: number; amount: number }
  | { t: 'hand-complete' }

export interface LegalActions {
  canFold: boolean
  canCheck: boolean
  canCall: boolean
  /** Chips needed to call. 0 when checking is legal. */
  callAmount: number
  /** True when a bet is legal (nobody has bet this street). */
  canBet: boolean
  /** True when a raise is legal (someone has bet this street). */
  canRaise: boolean
  /** Smallest legal total-committed for a bet or raise. */
  minRaiseTo: number
  /** Largest legal total-committed, i.e. all in. */
  maxRaiseTo: number
  /** True when the only way to raise is to go all in for less than a min-raise. */
  raiseIsAllin: boolean
}

/** Number of seats still contesting the pot, folded seats excluded. */
export function playersInHand(state: HandState): number {
  let n = 0
  for (const s of state.seats) if (s.status === 'active' || s.status === 'allin') n++
  return n
}

/** Number of seats that can still make a betting decision. */
export function playersAbleToAct(state: HandState): number {
  let n = 0
  for (const s of state.seats) if (s.status === 'active' && s.stack > 0) n++
  return n
}

export const heroSeat = (state: HandState): SeatState | null =>
  state.seats.find((s) => s.isHero) ?? null

export const seatAt = (state: HandState, i: number): SeatState => {
  const s = state.seats[i]
  if (!s) throw new Error(`no seat ${i}`)
  return s
}

/** Effective stack in big blinds, useful for sizing logic and display. */
export const stackInBb = (seat: SeatState, config: TableConfig): number => seat.stack / config.bb

/** Stack-to-pot ratio for the acting seat, the key postflop commitment signal. */
export function spr(state: HandState, seatIndex: number): number {
  const s = seatAt(state, seatIndex)
  if (state.pot <= 0) return Infinity
  return s.stack / state.pot
}
