/**
 * The hand state machine: create a hand, ask what is legal, apply an action.
 *
 * Everything here is pure. applyAction returns a fresh state and the list of
 * events the action caused, including automatic street advancement, board deals
 * and showdown. Callers never mutate state and never have to remember to call
 * "advance street" themselves.
 */

import { FULL_DECK, type Card } from '../cards'
import { evaluate7, describeScore } from '../evaluator'
import { makeRng } from '../rng'
import { positionOrder, type Position } from '../positions'
import { buildPots } from './pots'
import {
  BETTING_STREETS,
  playersAbleToAct,
  playersInHand,
  seatAt,
  type Action,
  type ActionRecord,
  type Award,
  type HandEvent,
  type HandState,
  type LegalActions,
  type SeatState,
  type SidePot,
  type Street,
  type TableConfig,
} from './types'

export interface SeatSetup {
  playerId: string
  stack: number
  isHero?: boolean
  /** Seats marked out are not dealt in. */
  sittingOut?: boolean
}

export interface CreateHandOptions {
  handId: string
  seed: number
  config: TableConfig
  seats: readonly SeatSetup[]
  buttonSeat: number
  /** Deal hole cards for these seats only; others get null (hidden). Default: all. */
  revealAll?: boolean
  /** Pre-set the deck for tests and replays; must be a permutation of 0..51. */
  deck?: readonly Card[]
}

export interface Applied {
  state: HandState
  events: HandEvent[]
}

/**
 * Create and start a hand: assign positions, shuffle, post blinds, deal hole
 * cards and set the first seat to act.
 */
export function createHand(opts: CreateHandOptions): Applied {
  const { config, buttonSeat, handId, seed } = opts
  if (opts.seats.length !== config.seats) {
    throw new Error(`expected ${config.seats} seats, got ${opts.seats.length}`)
  }

  const dealtIn: number[] = []
  for (let i = 0; i < opts.seats.length; i++) {
    const s = opts.seats[i]!
    if (!s.sittingOut && s.stack > 0) dealtIn.push(i)
  }
  if (dealtIn.length < 2) throw new Error('need at least two seats with chips')

  // Positions run from one seat left of the button, over the seats dealt in.
  const buttonOffset = dealtIn.indexOf(buttonSeat)
  if (buttonOffset < 0) throw new Error(`button seat ${buttonSeat} is not dealt in`)
  const order = positionOrder(dealtIn.length)
  const positionOf = new Map<number, Position>()
  for (let k = 0; k < dealtIn.length; k++) {
    // dealtIn[(buttonOffset + 1 + k) % n] gets order[k]; the button itself is last.
    const seat = dealtIn[(buttonOffset + 1 + k) % dealtIn.length]!
    positionOf.set(seat, order[k]!)
  }

  const seats: SeatState[] = opts.seats.map((s, i) => ({
    seatIndex: i,
    playerId: s.playerId,
    stack: s.stack,
    committed: 0,
    totalCommitted: 0,
    holeCards: null,
    status: dealtIn.includes(i) ? 'active' : 'out',
    hasActed: false,
    isHero: !!s.isHero,
    position: positionOf.get(i) ?? 'BTN',
  }))

  const deck = opts.deck ? [...opts.deck] : shuffled(seed)
  let state: HandState = {
    handId,
    seed,
    config,
    buttonSeat,
    seats,
    board: [],
    street: 'preflop',
    pot: 0,
    pots: [],
    actingSeat: null,
    lastAggressorSeat: null,
    currentBet: 0,
    minRaiseTo: 0,
    lastRaiseSize: config.bb,
    history: [],
    nodeCounter: 0,
    awards: [],
    deck,
    deckIndex: 0,
  }

  const events: HandEvent[] = [{ t: 'hand-start', handId, buttonSeat }]

  // Blinds. Heads up the button posts the small blind.
  const sbSeat = findByPosition(state, dealtIn.length === 2 ? 'BTN' : 'SB')
  const bbSeat = findByPosition(state, 'BB')
  state = postBlind(state, sbSeat, config.sb)
  events.push({ t: 'post', seat: sbSeat, amount: Math.min(config.sb, seats[sbSeat]!.stack + config.sb), kind: 'sb' })
  state = postBlind(state, bbSeat, config.bb)
  events.push({ t: 'post', seat: bbSeat, amount: seatAt(state, bbSeat).committed, kind: 'bb' })

  let highest = config.bb
  let firstToAct = firstToActPreflop(state)
  if (config.straddle && config.straddle > config.bb) {
    // A straddle is a third blind: it is posted by the first seat to act, and
    // action then begins to that seat's left. The straddler keeps the option.
    const straddleSeat = firstToAct
    state = postBlind(state, straddleSeat, config.straddle)
    events.push({ t: 'post', seat: straddleSeat, amount: seatAt(state, straddleSeat).committed, kind: 'straddle' })
    highest = config.straddle
    firstToAct = nextOccupied(state, straddleSeat)
  }

  state = {
    ...state,
    currentBet: highest,
    lastRaiseSize: highest,
    minRaiseTo: highest * 2,
    pot: sumCommitted(state),
  }

  // Hole cards.
  for (const seat of dealtIn) {
    const a = state.deck[state.deckIndex]!
    const b = state.deck[state.deckIndex + 1]!
    state = {
      ...state,
      deckIndex: state.deckIndex + 2,
      seats: replaceSeat(state.seats, seat, { holeCards: [a, b] as const }),
    }
  }
  for (const seat of dealtIn) {
    const s = seatAt(state, seat)
    const visible = opts.revealAll || s.isHero
    events.push({ t: 'deal-hole', seat, cards: visible ? s.holeCards : null })
  }

  state = { ...state, actingSeat: nextToAct(state, firstToAct) }
  // Everyone all-in from the blinds is possible with tiny stacks.
  if (state.actingSeat === null) state = advanceUntilActionOrEnd(state, events)
  return { state, events }
}

function shuffled(seed: number): Card[] {
  const deck = [...FULL_DECK]
  makeRng(seed).shuffle(deck)
  return deck
}

function findByPosition(state: HandState, p: Position): number {
  const seat = state.seats.find((s) => s.status !== 'out' && s.position === p)
  if (!seat) throw new Error(`no seat at position ${p}`)
  return seat.seatIndex
}

function firstToActPreflop(state: HandState): number {
  const inHand = state.seats.filter((s) => s.status !== 'out')
  if (inHand.length === 2) {
    // Heads up: the button/small blind acts first preflop.
    return findByPosition(state, 'BTN')
  }
  const bb = findByPosition(state, 'BB')
  return nextOccupied(state, bb)
}

function nextOccupied(state: HandState, from: number): number {
  const n = state.seats.length
  for (let i = 1; i <= n; i++) {
    const seat = (from + i) % n
    if (seatAt(state, seat).status !== 'out') return seat
  }
  throw new Error('no occupied seats')
}

function postBlind(state: HandState, seat: number, amount: number): HandState {
  const s = seatAt(state, seat)
  const paid = Math.min(amount, s.stack)
  const seats = replaceSeat(state.seats, seat, {
    stack: s.stack - paid,
    committed: s.committed + paid,
    totalCommitted: s.totalCommitted + paid,
    status: s.stack - paid === 0 ? 'allin' : s.status,
  })
  return { ...state, seats, pot: state.pot + paid }
}

function replaceSeat(
  seats: readonly SeatState[],
  index: number,
  patch: Partial<SeatState>,
): SeatState[] {
  const out = seats.slice()
  out[index] = { ...out[index]!, ...patch }
  return out
}

const sumCommitted = (state: HandState): number =>
  state.seats.reduce((n, s) => n + s.totalCommitted, 0)

/** The next seat that must act, or null when the street's betting is done. */
function nextToAct(state: HandState, from: number): number | null {
  const n = state.seats.length
  // Start at `from` itself, then walk forward.
  for (let i = 0; i < n; i++) {
    const seat = (from + i) % n
    const s = seatAt(state, seat)
    if (s.status !== 'active' || s.stack <= 0) continue
    if (!s.hasActed || s.committed < state.currentBet) return seat
  }
  return null
}

export function legalActions(state: HandState): LegalActions {
  const none: LegalActions = {
    canFold: false,
    canCheck: false,
    canCall: false,
    callAmount: 0,
    canBet: false,
    canRaise: false,
    minRaiseTo: 0,
    maxRaiseTo: 0,
    raiseIsAllin: false,
  }
  if (state.actingSeat === null) return none
  const s = seatAt(state, state.actingSeat)
  if (s.status !== 'active' || s.stack <= 0) return none

  const toCall = Math.max(0, state.currentBet - s.committed)
  const maxRaiseTo = s.committed + s.stack
  const someoneBet = state.currentBet > 0
  // A raise needs chips beyond a call, and at least two players able to act, or
  // one player and one who is all-in for less (which a raise can still target).
  const canAggress = maxRaiseTo > state.currentBet
  const minRaiseTo = Math.min(maxRaiseTo, Math.max(state.minRaiseTo, state.currentBet + state.lastRaiseSize))

  return {
    canFold: toCall > 0,
    canCheck: toCall === 0,
    canCall: toCall > 0,
    callAmount: Math.min(toCall, s.stack),
    canBet: !someoneBet && canAggress,
    canRaise: someoneBet && canAggress,
    minRaiseTo,
    maxRaiseTo,
    raiseIsAllin: canAggress && maxRaiseTo < Math.max(state.minRaiseTo, state.currentBet + state.lastRaiseSize),
  }
}

export class IllegalActionError extends Error {}

/** Apply one action for the seat currently to act. */
export function applyAction(state: HandState, action: Action): Applied {
  if (state.actingSeat === null) throw new IllegalActionError('no seat is to act')
  const seat = state.actingSeat
  const s = seatAt(state, seat)
  const legal = legalActions(state)
  const events: HandEvent[] = []
  const potBefore = state.pot
  const facingBet = Math.max(0, state.currentBet - s.committed)
  const inHandBefore = playersInHand(state)

  let next = state
  let amount = 0
  let isAllin = false
  let normalised: Action = action

  switch (action.type) {
    case 'fold': {
      if (!legal.canFold) throw new IllegalActionError('cannot fold when checking is free')
      next = { ...next, seats: replaceSeat(next.seats, seat, { status: 'folded', hasActed: true }) }
      break
    }
    case 'check': {
      if (!legal.canCheck) throw new IllegalActionError(`cannot check facing ${facingBet}`)
      next = { ...next, seats: replaceSeat(next.seats, seat, { hasActed: true }) }
      break
    }
    case 'call': {
      if (!legal.canCall) throw new IllegalActionError('nothing to call')
      amount = legal.callAmount
      isAllin = amount >= s.stack
      next = commit(next, seat, amount, true)
      break
    }
    case 'allin': {
      amount = s.stack
      isAllin = true
      const to = s.committed + amount
      normalised = to > state.currentBet ? { type: 'raise', to } : { type: 'call' }
      next = commit(next, seat, amount, true)
      if (to > state.currentBet) next = registerAggression(next, seat, to, state.currentBet)
      break
    }
    case 'bet':
    case 'raise': {
      const to = action.to
      if (to === undefined) throw new IllegalActionError('bet and raise need a target')
      // 'bet' and 'raise' both mean "make my total for this street `to`". Which
      // word applies is a function of whether anyone has bet yet, so normalise it
      // here rather than making every caller track it. The history keeps the
      // correct word so the hand reads naturally in the review panel.
      if (!legal.canBet && !legal.canRaise) {
        throw new IllegalActionError('cannot bet or raise here')
      }
      const kind: 'bet' | 'raise' = legal.canBet ? 'bet' : 'raise'
      if (to > legal.maxRaiseTo) throw new IllegalActionError(`cannot commit ${to}, max is ${legal.maxRaiseTo}`)
      const isShove = to === legal.maxRaiseTo
      if (to < legal.minRaiseTo && !isShove) {
        throw new IllegalActionError(`raise to ${to} is below the minimum of ${legal.minRaiseTo}`)
      }
      amount = to - s.committed
      isAllin = amount >= s.stack
      normalised = { type: kind, to }
      next = commit(next, seat, amount, true)
      next = registerAggression(next, seat, to, state.currentBet)
      break
    }
    default:
      throw new IllegalActionError(`unsupported action ${action.type}`)
  }

  const record: ActionRecord = {
    nodeId: state.nodeCounter,
    street: state.street,
    seat,
    position: s.position,
    action: normalised,
    amount,
    committedAfter: seatAt(next, seat).committed,
    potBefore,
    facingBet,
    playersInHand: inHandBefore,
    allin: isAllin,
  }
  next = { ...next, history: [...next.history, record], nodeCounter: next.nodeCounter + 1 }
  events.push({ t: 'act', seat, action: normalised, amount, allin: isAllin })

  next = { ...next, actingSeat: nextToAct(next, (seat + 1) % next.seats.length) }
  next = advanceUntilActionOrEnd(next, events)
  return { state: next, events }
}

function commit(state: HandState, seat: number, amount: number, markActed: boolean): HandState {
  const s = seatAt(state, seat)
  const paid = Math.min(amount, s.stack)
  const stack = s.stack - paid
  return {
    ...state,
    pot: state.pot + paid,
    seats: replaceSeat(state.seats, seat, {
      stack,
      committed: s.committed + paid,
      totalCommitted: s.totalCommitted + paid,
      status: stack === 0 ? 'allin' : s.status,
      hasActed: markActed ? true : s.hasActed,
    }),
  }
}

/**
 * Record a bet or raise: raise the current bet, set the next minimum, and clear
 * hasActed for everyone else. An all-in that does not reach a full min-raise
 * does not reopen the action, so those who already matched keep hasActed.
 */
function registerAggression(
  state: HandState,
  seat: number,
  to: number,
  previousBet: number,
): HandState {
  const increment = to - previousBet
  const fullRaise = increment >= state.lastRaiseSize
  const seats = state.seats.map((s) => {
    if (s.seatIndex === seat) return { ...s, hasActed: true }
    if (s.status !== 'active') return s
    if (!fullRaise && s.committed >= previousBet && s.hasActed) return s
    return { ...s, hasActed: false }
  })
  return {
    ...state,
    seats,
    currentBet: to,
    lastAggressorSeat: seat,
    lastRaiseSize: fullRaise ? increment : state.lastRaiseSize,
    minRaiseTo: to + (fullRaise ? increment : state.lastRaiseSize),
  }
}

/**
 * Advance the hand as far as it can go without a decision: close streets, deal
 * the board, run out an all-in, and settle. Appends to `events`.
 */
function advanceUntilActionOrEnd(state: HandState, events: HandEvent[]): HandState {
  let s = state
  for (let guard = 0; guard < 32; guard++) {
    if (s.street === 'complete') return s
    if (s.actingSeat !== null) return s

    // Everyone but one player folded: award immediately, no showdown.
    if (playersInHand(s) <= 1) {
      s = closeStreet(s, events)
      return settle(s, events, false)
    }

    // Street's betting is closed.
    s = closeStreet(s, events)

    // Nobody can act any more: run the board out and show down.
    if (playersAbleToAct(s) <= 1 && !anyoneCanStillBeRaised(s)) {
      while (s.board.length < 5) s = dealBoard(s, events)
      return settle(s, events, true)
    }

    if (s.street === 'river') return settle(s, events, true)

    s = dealBoard(s, events)
    s = { ...s, actingSeat: nextToAct(s, firstToActPostflop(s)) }
  }
  throw new Error('hand failed to terminate')
}

/**
 * True when at least two players still have chips and a decision to make. One
 * active player facing an all-in still has a call decision, which is handled by
 * nextToAct rather than here.
 */
function anyoneCanStillBeRaised(state: HandState): boolean {
  let withChips = 0
  for (const s of state.seats) if (s.status === 'active' && s.stack > 0) withChips++
  return withChips >= 2
}

/** Move this street's bets into the pot and reset per-street bookkeeping. */
function closeStreet(state: HandState, events: HandEvent[]): HandState {
  const anyCommitted = state.seats.some((s) => s.committed > 0)
  const seats = state.seats.map((s) => ({ ...s, committed: 0, hasActed: false }))
  const next: HandState = {
    ...state,
    seats,
    currentBet: 0,
    minRaiseTo: state.config.bb,
    lastRaiseSize: state.config.bb,
    lastAggressorSeat: null,
  }
  if (anyCommitted) events.push({ t: 'collect', street: state.street, pot: next.pot })
  return next
}

function dealBoard(state: HandState, events: HandEvent[]): HandState {
  const n = state.board.length
  const count = n === 0 ? 3 : 1
  const cards: Card[] = []
  let idx = state.deckIndex
  for (let i = 0; i < count; i++) cards.push(state.deck[idx++]!)
  const street: Street = n === 0 ? 'flop' : n === 3 ? 'turn' : 'river'
  const next: HandState = {
    ...state,
    board: [...state.board, ...cards],
    deckIndex: idx,
    street,
  }
  events.push({ t: 'board', street, cards })
  return next
}

function firstToActPostflop(state: HandState): number {
  const inHand = state.seats.filter((s) => s.status !== 'out')
  if (inHand.length === 2) return findByPosition(state, 'BB')
  return nextOccupied(state, state.buttonSeat)
}

/** Return an uncalled bet, build pots, award them and finish the hand. */
function settle(state: HandState, events: HandEvent[], showdown: boolean): HandState {
  let s = state

  // Uncalled portion of the last bet goes back. After closeStreet the committed
  // amounts are zeroed, so compare totalCommitted instead.
  const contenders = s.seats.filter((x) => x.status === 'active' || x.status === 'allin')
  if (contenders.length >= 1) {
    const sorted = [...s.seats].sort((a, b) => b.totalCommitted - a.totalCommitted)
    const top = sorted[0]!
    const second = sorted[1]?.totalCommitted ?? 0
    if (top.totalCommitted > second && (top.status === 'active' || top.status === 'allin')) {
      const refund = top.totalCommitted - second
      s = {
        ...s,
        pot: s.pot - refund,
        seats: replaceSeat(s.seats, top.seatIndex, {
          stack: top.stack + refund,
          totalCommitted: top.totalCommitted - refund,
          status: top.status === 'allin' && top.stack + refund > 0 ? 'active' : top.status,
        }),
      }
      events.push({ t: 'return-uncalled', seat: top.seatIndex, amount: refund })
    }
  }

  const pots = buildPots(s.seats)
  s = { ...s, pots, street: 'showdown' }

  // Scores for everyone still in.
  const scores = new Map<number, number>()
  const stillIn = s.seats.filter((x) => x.status === 'active' || x.status === 'allin')
  if (showdown && stillIn.length > 1) {
    const b = s.board
    for (const seat of stillIn) {
      const h = seat.holeCards!
      const score = evaluate7(h[0], h[1], b[0]!, b[1]!, b[2]!, b[3]!, b[4]!)
      scores.set(seat.seatIndex, score)
    }
    // Reveal in showdown order: last aggressor first, else first left of button.
    for (const seat of showdownOrder(s, stillIn)) {
      const score = scores.get(seat.seatIndex)!
      events.push({
        t: 'reveal',
        seat: seat.seatIndex,
        cards: seat.holeCards!,
        score,
        description: describeScore(score),
      })
    }
  }

  const awards: Award[] = []
  for (let pi = 0; pi < pots.length; pi++) {
    const pot = pots[pi]!
    const eligible = pot.eligible.filter((i) => {
      const st = seatAt(s, i).status
      return st === 'active' || st === 'allin'
    })
    if (eligible.length === 0) continue

    let winners: number[]
    if (scores.size === 0) {
      winners = eligible.slice(0, 1)
    } else {
      let best = -1
      winners = []
      for (const i of eligible) {
        const sc = scores.get(i) ?? -1
        if (sc > best) {
          best = sc
          winners = [i]
        } else if (sc === best) winners.push(i)
      }
    }

    // Split, with the odd chip to the first winner left of the button.
    const share = Math.floor(pot.amount / winners.length)
    let remainder = pot.amount - share * winners.length
    const ordered = oddChipOrder(s, winners)
    for (const seatIndex of ordered) {
      let amt = share
      if (remainder > 0) {
        amt += 1
        remainder -= 1
      }
      if (amt === 0) continue
      awards.push({
        seat: seatIndex,
        amount: amt,
        potIndex: pi,
        score: scores.get(seatIndex) ?? null,
        description: scores.has(seatIndex) ? describeScore(scores.get(seatIndex)!) : null,
      })
      s = {
        ...s,
        seats: replaceSeat(s.seats, seatIndex, { stack: seatAt(s, seatIndex).stack + amt }),
      }
      events.push({ t: 'award', seat: seatIndex, amount: amt, potIndex: pi })
    }
  }

  s = { ...s, awards, street: 'complete', actingSeat: null }
  events.push({ t: 'hand-complete' })
  return s
}

function showdownOrder(state: HandState, stillIn: readonly SeatState[]): SeatState[] {
  const lastAggressor = [...state.history].reverse().find((h) => h.action.type === 'bet' || h.action.type === 'raise')
  const start = lastAggressor ? lastAggressor.seat : nextOccupied(state, state.buttonSeat)
  const n = state.seats.length
  const out: SeatState[] = []
  for (let i = 0; i < n; i++) {
    const seat = (start + i) % n
    const s = stillIn.find((x) => x.seatIndex === seat)
    if (s) out.push(s)
  }
  return out
}

function oddChipOrder(state: HandState, winners: readonly number[]): number[] {
  const n = state.seats.length
  const out: number[] = []
  for (let i = 1; i <= n; i++) {
    const seat = (state.buttonSeat + i) % n
    if (winners.includes(seat)) out.push(seat)
  }
  return out
}

/** All the seats a hand is contested between, for range tracking. */
export const contenders = (state: HandState): SeatState[] =>
  state.seats.filter((s) => s.status === 'active' || s.status === 'allin')

/** Convenience: apply a sequence of actions, throwing on the first illegal one. */
export function applyActions(state: HandState, actions: readonly Action[]): Applied {
  let s = state
  const events: HandEvent[] = []
  for (const a of actions) {
    const r = applyAction(s, a)
    s = r.state
    events.push(...r.events)
  }
  return { state: s, events }
}

export type { Applied as AppliedResult }
