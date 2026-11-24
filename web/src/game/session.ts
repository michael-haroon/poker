/**
 * Session and hand orchestration.
 *
 * The controller runs bots until hero has a decision to make, then stops. It also
 * feeds the range trackers: every villain action is observed with the exact node
 * that villain faced and the mode it was in, which is what makes the ranges the
 * app shows and scores against exact rather than reconstructed.
 *
 * Nothing here touches React or the DOM, so the same code runs in tests and in
 * the headless simulator.
 */

import type { Card } from '../engine/cards'
import { makeRng, type Rng } from '../engine/rng'
import { applyAction, createHand, legalActions, type SeatSetup } from '../engine/state/hand'
import {
  seatAt,
  type Action,
  type HandEvent,
  type HandState,
  type LegalActions,
  type TableConfig,
} from '../engine/state/types'
import { decideForSeat, type BotDecision } from '../bots/play'
import { TableTrackers, type RangeTracker } from '../bots/range-tracker'
import {
  initialModeState,
  stepMode,
  type GearFrequency,
  type Mode,
  type ModeState,
  type ModeTransition,
} from '../bots/modes'
import type { Profile } from '../bots/profile'
import { buildNode, type DecisionNode } from '../bots/node'
import { positionOrder, type Position } from '../engine/positions'
import { makeProfile } from '../bots/jitter'
import type { Street } from '../engine/state/types'

export interface SessionSeat {
  seatIndex: number
  profile: Profile
  stack: number
  modeState: ModeState
  /** Mode changes so far this session, the ground truth for gear-shift scoring. */
  transitions: ModeTransition[]
}

export interface SessionConfig {
  config: TableConfig
  heroSeat: number
  heroBuyIn: number
  gearFrequency: GearFrequency
  seed: number
  /** Show villain cards at showdown even when hero folded. Default true: watching
   * showdowns is the only labelled training data live poker gives you. */
  watchFoldedHands: boolean
  /**
   * Fix hero in one position to drill it, or let the button rotate normally.
   * When fixed, the opponents rotate around hero instead, so the same seat is not
   * always the same player.
   */
  heroPosition?: Position | 'rotate'
  /**
   * Skip straight to a later street. Preflop is then played out by a competent
   * reference player on hero's behalf, and hands where hero would not have got
   * there are redealt, so the spot is one a solid player actually reaches.
   */
  startStreet?: Street
  /**
   * Deal only seats 0..dealtSeats-1 and sit the rest out, for short-handed drills
   * on a six- or nine-seat table. Unset deals every seat.
   */
  dealtSeats?: number
}

/**
 * Anything that wants to watch the same bot actions the trackers see, with the
 * node each bot actually faced. The range builder uses it for its "assume
 * nothing" baseline.
 */
export interface ActionObserver {
  onBoard(cards: readonly Card[]): void
  observe(seatIndex: number, action: Action, node: DecisionNode, mode: Mode, nodeId: number): void
}

export interface HeroDecision {
  state: HandState
  legal: LegalActions
  node: DecisionNode
}

export interface HandRecord {
  handNumber: number
  handId: string
  seed: number
  buttonSeat: number
  finalState: HandState
  /** Per-villain range history for the review screen. */
  trackers: Map<number, RangeTracker>
  /** Net result per seat in dollars. */
  net: Map<number, number>
  heroNet: number
  /** Modes each seat was in during this hand. */
  modes: Map<number, Mode>
}

export class Session {
  readonly config: SessionConfig
  readonly seats: SessionSeat[]
  /** Hands dealt, including any discarded by a street drill. Seeds and mode timeline. */
  handNumber = 0
  /** Hands that actually counted toward the session. */
  handsPlayed = 0
  buttonSeat: number
  heroStack: number
  private rng: Rng
  /** Plays hero's preflop when a drill starts on a later street. */
  readonly heroStandIn: Profile
  readonly history: HandRecord[] = []

  constructor(config: SessionConfig, profiles: readonly Profile[]) {
    this.config = config
    this.rng = makeRng(config.seed)
    this.heroStack = config.heroBuyIn
    let p = 0
    this.seats = Array.from({ length: config.config.seats }, (_, seatIndex) => {
      if (seatIndex === config.heroSeat) {
        return {
          seatIndex,
          profile: profiles[0]!, // unused for hero, kept so the array is uniform
          stack: config.heroBuyIn,
          modeState: initialModeState(),
          transitions: [],
        }
      }
      const profile = profiles[p++ % profiles.length]!
      return {
        seatIndex,
        stack: Math.round(profile.buyInBb * config.config.bb),
        profile,
        modeState: initialModeState(),
        transitions: [],
      }
    })
    this.buttonSeat = config.heroSeat
    // A competent reference player stands in for hero when a drill starts on a
    // later street, so the flop you are dropped onto is one a solid preflop player
    // would actually have reached rather than an arbitrary runout.
    this.heroStandIn = makeProfile('TAG', config.seed ^ 0x5a5a, { name: 'reference', id: 'hero-stand-in' })
  }

  get heroSeat(): number {
    return this.config.heroSeat
  }

  isHero(seatIndex: number): boolean {
    return seatIndex === this.config.heroSeat
  }

  profileFor(seatIndex: number): Profile {
    return this.seats[seatIndex]!.profile
  }

  modeFor(seatIndex: number): Mode {
    return this.seats[seatIndex]!.modeState.mode
  }

  /** Top players back up the way live players do, and rebuy the busted. */
  private refresh(): void {
    for (const s of this.seats) {
      if (this.isHero(s.seatIndex)) {
        // Top back up below half the chosen depth, which is both what the session
        // review tells you to do at a real table and what keeps a drill at the
        // depth you selected instead of drifting short after a losing stretch.
        if (s.stack < this.config.heroBuyIn * 0.5) s.stack = this.config.heroBuyIn
        continue
      }
      const p = s.profile
      const target = Math.round(p.buyInBb * this.config.config.bb)
      const floor = p.topUpBelowBb === null ? this.config.config.bb : p.topUpBelowBb * this.config.config.bb
      if (s.stack < floor) s.stack = target
    }
  }

  /**
   * The button seat that puts hero in a given position.
   *
   * Positions run from one seat left of the button, so hero at seat H holds
   * positionOrder[k] when button = H - 1 - k.
   */
  /** How many seats are dealt in. They are always seats 0..n-1. */
  get dealtSeats(): number {
    return Math.min(this.config.config.seats, Math.max(2, this.config.dealtSeats ?? this.config.config.seats))
  }

  private buttonForHeroPosition(position: Position): number {
    const n = this.dealtSeats
    const order = positionOrder(n)
    const k = order.indexOf(position)
    if (k < 0) throw new Error(`position ${position} does not exist at a ${n}-handed table`)
    return (this.config.heroSeat - 1 - k + 2 * n) % n
  }

  startHand(): HandController {
    this.refresh()
    this.handNumber++

    const fixed = this.config.heroPosition && this.config.heroPosition !== 'rotate'
    if (fixed) {
      this.buttonSeat = this.buttonForHeroPosition(this.config.heroPosition as Position)
      // Hero stays put, so rotate the opponents around them. Otherwise the same
      // player would sit in the same seat every hand and the drill would be one
      // fixed configuration rather than one fixed position.
      this.rotateOpponents()
    } else {
      this.buttonSeat = (this.buttonSeat + 1) % this.dealtSeats
    }

    const dealt = this.dealtSeats
    const seats: SeatSetup[] = this.seats.map((s) => ({
      playerId: this.isHero(s.seatIndex) ? 'hero' : s.profile.id,
      stack: s.stack,
      isHero: this.isHero(s.seatIndex),
      sittingOut: s.seatIndex >= dealt,
    }))
    const seed = (this.config.seed * 1_000_003 + this.handNumber * 104_729) | 0
    return new HandController(this, seats, seed)
  }

  /**
   * Shift every opponent one seat along, carrying their stack, mode and read
   * history with them. The player you tagged stays the player you tagged; only
   * where they are sitting changes.
   */
  private rotateOpponents(): void {
    const others = this.seats.filter((s) => !this.isHero(s.seatIndex) && s.seatIndex < this.dealtSeats)
    if (others.length < 2) return
    const carried = others.map((s) => ({ profile: s.profile, stack: s.stack, modeState: s.modeState, transitions: s.transitions }))
    for (let i = 0; i < others.length; i++) {
      const from = carried[(i + 1) % carried.length]!
      const seat = others[i]!
      seat.profile = from.profile
      seat.stack = from.stack
      seat.modeState = from.modeState
      seat.transitions = from.transitions
    }
  }

  /**
   * Fold the hand's outcome back into the session and step every bot's mode.
   *
   * The hand must be finished. Committing a hand that is still in progress would
   * bank everyone's mid-hand stacks and quietly destroy whatever is in the pot,
   * which drains stacks a little at a time and is invisible until somebody is
   * playing for two dollars.
   */
  finishHand(record: HandRecord): void {
    if (record.finalState.street !== 'complete') {
      throw new Error(
        `cannot finish hand ${record.handId}: it is still on the ${record.finalState.street}`,
      )
    }
    for (const s of this.seats) {
      const final = record.finalState.seats[s.seatIndex]!
      const start = s.stack
      s.stack = final.stack
      if (this.isHero(s.seatIndex)) {
        this.heroStack = final.stack
        continue
      }
      const bb = this.config.config.bb
      const outcome = {
        netBb: (final.stack - start) / bb,
        showdown: record.finalState.awards.some((a) => a.score !== null),
        lostAsFavourite: false,
        stackBb: final.stack / bb,
        startStackBb: start / bb,
      }
      const { state, transition } = stepMode(
        s.modeState,
        s.profile.gears,
        outcome,
        this.handNumber,
        this.rng,
        this.config.gearFrequency,
      )
      s.modeState = state
      if (transition) s.transitions.push(transition)
    }
    this.handsPlayed++
    this.history.push(record)
  }
}

export class HandController {
  readonly session: Session
  state: HandState
  readonly trackers: TableTrackers
  readonly startStacks: Map<number, number>
  private queued: HandEvent[]
  private lastBoardLength = 0
  private modesThisHand = new Map<number, Mode>()
  private rng: Rng
  /** Bot decisions this hand, for the dev inspector and review. */
  readonly botDecisions: { seat: number; decision: BotDecision }[] = []
  /** Extra watchers fed exactly what the trackers are fed. Add before advancing. */
  readonly observers: ActionObserver[] = []

  constructor(session: Session, seats: readonly SeatSetup[], seed: number) {
    this.session = session
    this.rng = makeRng(seed)
    const created = createHand({
      handId: `h${session.handNumber}`,
      seed,
      config: session.config.config,
      seats,
      buttonSeat: session.buttonSeat,
      revealAll: true,
    })
    this.state = created.state
    this.queued = [...created.events]
    // Capture the stacks as they were BEFORE the blinds went in. Reading them off
    // the created state would miss the posted blinds, so a hand played from the
    // small blind would report a net result that was short by the blind.
    this.startStacks = new Map(seats.map((s, i) => [i, s.stack]))

    const heroCards = this.heroCards()
    const villainSeats = this.state.seats
      .filter((s) => s.status !== 'out' && !session.isHero(s.seatIndex))
      .map((s) => ({ seatIndex: s.seatIndex, profile: session.profileFor(s.seatIndex) }))
    this.trackers = new TableTrackers(villainSeats, heroCards)
    for (const s of this.state.seats) {
      if (!session.isHero(s.seatIndex)) this.modesThisHand.set(s.seatIndex, session.modeFor(s.seatIndex))
    }
  }

  heroCards(): readonly Card[] | null {
    const hero = this.state.seats[this.session.heroSeat]
    return hero?.holeCards ? [...hero.holeCards] : null
  }

  /** Events produced since the last drain, in order. */
  drainEvents(): HandEvent[] {
    const out = this.queued
    this.queued = []
    return out
  }

  get isComplete(): boolean {
    return this.state.street === 'complete'
  }

  get heroToAct(): boolean {
    return this.state.actingSeat === this.session.heroSeat
  }

  heroDecision(): HeroDecision | null {
    if (!this.heroToAct) return null
    return {
      state: this.state,
      legal: legalActions(this.state),
      node: buildNode(this.state, this.session.heroSeat),
    }
  }

  /**
   * Let exactly one bot act. Returns false when it is hero's turn or the hand is
   * over. The UI steps one bot at a time so the user can watch the table act in
   * order, which is most of what makes a trainer feel like a table.
   */
  advanceOne(): boolean {
    if (this.isComplete || this.heroToAct) return false
    const seatIndex = this.state.actingSeat!
    const profile = this.session.profileFor(seatIndex)
    const mode = this.modesThisHand.get(seatIndex) ?? 'steady'
    const decision = decideForSeat(this.state, seatIndex, profile, mode, this.rng)
    this.botDecisions.push({ seat: seatIndex, decision })
    const nodeId = this.state.nodeCounter
    const applied = applyAction(this.state, decision.action)
    // Observe with the node the bot actually faced, and the action the reducer
    // normalised it to, so bet and raise cannot drift apart.
    const record = applied.state.history[applied.state.history.length - 1]!
    this.trackers.observe(seatIndex, record.action, decision.node, mode, nodeId)
    for (const o of this.observers) o.observe(seatIndex, record.action, decision.node, mode, nodeId)
    this.state = applied.state
    this.queued.push(...applied.events)
    this.syncBoard()
    return true
  }

  /**
   * Run bots until hero must act or the hand ends. Returns true when hero has a
   * decision waiting.
   */
  advance(maxSteps = 200): boolean {
    let steps = 0
    while (this.advanceOne()) {
      if (steps++ > maxSteps) throw new Error('hand failed to advance')
    }
    return this.heroToAct
  }

  /**
   * Play the hand forward to the drill's starting street, with a competent
   * reference player making hero's decisions on the way.
   *
   * Returns false when hero did not arrive with a decision to make, because they
   * folded, got all in, or the hand ended. The caller should discard the hand and
   * deal again: the point of a flop drill is to be handed a flop, and screening
   * for that is what makes the spot one a solid preflop player would have reached
   * rather than an arbitrary runout.
   */
  fastForwardTo(target: Street): boolean {
    const order: Street[] = ['preflop', 'flop', 'turn', 'river']
    const want = order.indexOf(target)
    if (want <= 0) return true

    let guard = 0
    while (!this.isComplete) {
      if (guard++ > 400) return false
      const reached = order.indexOf(this.state.street)
      if (reached >= want) break
      if (this.heroToAct) {
        const decision = decideForSeat(
          this.state,
          this.session.heroSeat,
          this.session.heroStandIn,
          'steady',
          this.rng,
        )
        this.heroAct(decision.action)
      } else if (!this.advanceOne()) {
        break
      }
    }

    if (this.isComplete) return false
    if (this.state.street !== target) return false
    const hero = this.state.seats[this.session.heroSeat]!
    if (hero.status !== 'active' || hero.stack <= 0) return false
    // There must be someone left to play against.
    const contenders = this.state.seats.filter((x) => x.status === 'active' || x.status === 'allin')
    if (contenders.length < 2) return false
    // Nothing the user did should be animated as if they had done it.
    this.queued = []
    return true
  }

  heroAct(action: Action): void {
    if (!this.heroToAct) throw new Error('not hero to act')
    const applied = applyAction(this.state, action)
    this.state = applied.state
    this.queued.push(...applied.events)
    this.syncBoard()
  }

  /** Tell the trackers about new board cards, which remove combos. */
  private syncBoard(): void {
    if (this.state.board.length > this.lastBoardLength) {
      const fresh = this.state.board.slice(this.lastBoardLength)
      this.trackers.onBoard(fresh)
      for (const o of this.observers) o.onBoard(fresh)
      this.lastBoardLength = this.state.board.length
    }
  }

  /** Villain models for the scorer: everyone still contesting the pot. */
  villainModels(): { seatIndex: number; profile: Profile; mode: Mode; range: Float32Array }[] {
    const out: { seatIndex: number; profile: Profile; mode: Mode; range: Float32Array }[] = []
    for (const s of this.state.seats) {
      if (this.session.isHero(s.seatIndex)) continue
      if (s.status !== 'active' && s.status !== 'allin') continue
      const tracker = this.trackers.get(s.seatIndex)
      if (!tracker) continue
      out.push({
        seatIndex: s.seatIndex,
        profile: this.session.profileFor(s.seatIndex),
        mode: this.modesThisHand.get(s.seatIndex) ?? 'steady',
        range: tracker.weights,
      })
    }
    return out
  }

  toRecord(): HandRecord {
    const net = new Map<number, number>()
    for (const s of this.state.seats) {
      net.set(s.seatIndex, s.stack - (this.startStacks.get(s.seatIndex) ?? s.stack))
    }
    const trackers = new Map<number, RangeTracker>()
    for (const t of this.trackers.all()) trackers.set(t.seatIndex, t)
    return {
      handNumber: this.session.handNumber,
      handId: this.state.handId,
      seed: this.state.seed,
      buttonSeat: this.state.buttonSeat,
      finalState: this.state,
      trackers,
      net,
      heroNet: net.get(this.session.heroSeat) ?? 0,
      modes: new Map(this.modesThisHand),
    }
  }
}
