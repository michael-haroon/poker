/**
 * What each of hero's options is worth against the villain's true range, and how
 * much the chosen action gave up.
 *
 * This is an exploitative best response, not a GTO comparison. The whole premise
 * of the app is that the right play depends on who you are facing, so every
 * number here is conditional on the villain's actual tendencies: their range
 * comes from the tracker, and their fold frequency comes from calling the same
 * decision function they play with on a hypothetical version of the node.
 *
 * Known limit, surfaced in the UI rather than hidden: the model is showdown
 * equity plus one street of fold equity. It does not price future streets, so it
 * slightly over-values calling with draws out of position and under-values
 * position. River spots are essentially exact.
 */

import { analyseBoard } from '../engine/board'
import type { Card } from '../engine/cards'
import { equityMultiway, equityVsRange } from '../engine/equity'
import { formatDollars, formatDollarsPrecise, toBb } from '../engine/money'
import { NUM_COMBOS, comboIndex } from '../engine/hand-classes'
import type { ComboWeights } from '../engine/range'
import { applyAction, legalActions } from '../engine/state/hand'
import { seatAt, type Action, type HandState } from '../engine/state/types'
import { actionDistribution, makeContext, aggressionProb } from '../bots/decide'
import type { Mode } from '../bots/modes'
import { buildNode } from '../bots/node'
import type { Profile } from '../bots/profile'
import { gradeFor, type Grade } from './grades'

export interface VillainModel {
  seatIndex: number
  profile: Profile
  mode: Mode
  /** True range at this node, from the tracker. Unnormalised weights are fine. */
  range: ComboWeights
}

export interface ActionEv {
  action: Action
  label: string
  /** Expected value in dollars, measured against folding. */
  ev: number
  /** Hero equity against the range that continues, when that is meaningful. */
  equity: number | null
  /** Probability every villain folds. */
  foldEquity: number | null
  /** Amount this action puts in. */
  invested: number
}

export interface ScoredDecision {
  actions: ActionEv[]
  best: ActionEv
  chosen: ActionEv | null
  evLossDollars: number
  evLossBb: number
  grade: Grade
  /** True when the numbers are Monte Carlo estimates over a multiway field. */
  approximate: boolean
  /** Villains still in the hand, in seat order. */
  villains: readonly number[]
  notes: string[]
}

export interface ScoreOptions {
  /** Candidate raise sizes to evaluate. Defaults to a spread of presets. */
  raiseSizes?: readonly number[]
  /** Trials for Monte Carlo paths. Lower for instant feedback. */
  trials?: number
  seed?: number
  /**
   * Discount on realised equity when out of position, and a small premium when
   * in position, to partly offset the missing future streets. 1 disables it.
   */
  realisation?: { inPosition: number; outOfPosition: number }
}

const DEFAULT_REALISATION = { inPosition: 1.04, outOfPosition: 0.92 }

/**
 * Score the decision hero currently faces.
 *
 * `villains` must contain every seat still contesting the pot other than hero.
 */
export function scoreDecision(
  state: HandState,
  villains: readonly VillainModel[],
  chosen: Action | null,
  opts: ScoreOptions = {},
): ScoredDecision {
  const seatIndex = state.actingSeat
  if (seatIndex === null) throw new Error('no decision to score')
  const hero = seatAt(state, seatIndex)
  if (!hero.holeCards) throw new Error('hero has no cards')
  const heroCards = hero.holeCards as readonly [Card, Card]
  const legal = legalActions(state)
  const board = state.board
  const bb = state.config.bb
  const trials = opts.trials ?? 20_000
  const seed = opts.seed ?? 0xa11c3
  const notes: string[] = []

  const live = villains.filter((v) => {
    const s = seatAt(state, v.seatIndex)
    return s.status === 'active' || s.status === 'allin'
  })
  const approximate = live.length > 1 || board.length === 0 || board.length === 3

  if (live.length === 0) {
    // Everyone folded already; nothing to decide against.
    const only: ActionEv = { action: { type: 'check' }, label: 'Check', ev: state.pot, equity: 1, foldEquity: 1, invested: 0 }
    return {
      actions: [only], best: only, chosen: only, evLossDollars: 0, evLossBb: 0,
      grade: 'best', approximate: false, villains: [], notes,
    }
  }

  const realisation = opts.realisation ?? DEFAULT_REALISATION
  const heroInPosition = buildNode(state, seatIndex).inPosition
  const realisationFactor = board.length === 5 ? 1 : heroInPosition ? realisation.inPosition : realisation.outOfPosition
  if (realisationFactor !== 1) {
    notes.push(
      `Equity is adjusted by ${((realisationFactor - 1) * 100).toFixed(0)}% for ${heroInPosition ? 'being in position' : 'being out of position'}, a heuristic standing in for the streets this model does not price.`,
    )
  }

  /** Hero equity against a set of continuing ranges. */
  const equityAgainst = (ranges: readonly ComboWeights[], applyRealisation: boolean): number => {
    if (ranges.length === 0) return 1
    const raw =
      ranges.length === 1
        ? equityVsRange(heroCards, ranges[0]!, board, { trials, seed, fast: true }).equity
        : equityMultiway(heroCards, ranges, board, { trials, seed }).equity
    if (!applyRealisation) return raw
    // Never push equity above 1 or below 0 with the heuristic.
    return Math.min(1, Math.max(0, raw * realisationFactor))
  }

  const pot = state.pot
  const toCall = legal.callAmount
  const actions: ActionEv[] = []

  // --- Fold ---------------------------------------------------------------
  if (legal.canFold) {
    actions.push({ action: { type: 'fold' }, label: 'Fold', ev: 0, equity: null, foldEquity: null, invested: 0 })
  }

  // --- Check --------------------------------------------------------------
  if (legal.canCheck) {
    const eq = equityAgainst(live.map((v) => v.range), true)
    actions.push({
      action: { type: 'check' },
      label: 'Check',
      ev: eq * pot,
      equity: eq,
      foldEquity: null,
      invested: 0,
    })
  }

  // --- Call ---------------------------------------------------------------
  if (legal.canCall) {
    const eq = equityAgainst(live.map((v) => v.range), true)
    actions.push({
      action: { type: 'call' },
      label: `Call ${formatDollars(toCall)}`,
      ev: eq * (pot + toCall) - toCall,
      equity: eq,
      foldEquity: null,
      invested: toCall,
    })
  }

  // --- Bets and raises ----------------------------------------------------
  if (legal.canBet || legal.canRaise) {
    const candidates = defaultRaiseSizes(state, legal.minRaiseTo, legal.maxRaiseTo)
    if (opts.raiseSizes === undefined && candidates.cappedAllIn) {
      notes.push(
        'All in is left out here because it would be more than three times the pot, which is not a size this game contains.',
      )
    }
    const sizes = (opts.raiseSizes ?? candidates.sizes).filter(
      (to) => to >= legal.minRaiseTo && to <= legal.maxRaiseTo,
    )
    for (const to of dedupe(sizes)) {
      const ev = evaluateAggression(state, seatIndex, heroCards, live, to, equityAgainst, trials, seed)
      const verb = legal.canBet ? 'Bet' : 'Raise to'
      actions.push({
        action: { type: legal.canBet ? 'bet' : 'raise', to },
        label: `${verb} ${formatDollars(to)}`,
        ev: ev.ev,
        equity: ev.equity,
        foldEquity: ev.foldEquity,
        invested: to - hero.committed,
      })
    }
  }

  actions.sort((a, b) => b.ev - a.ev)
  const best = actions[0]!
  const chosenEv = chosen ? matchAction(actions, chosen) : null
  const evLossDollars = chosenEv ? Math.max(0, best.ev - chosenEv.ev) : 0

  if (approximate) {
    notes.push(
      live.length > 1
        ? 'Multiway: these are Monte Carlo estimates that assume every player who continues goes to showdown.'
        : 'Preflop and flop equities are sampled rather than enumerated, so expect a few tenths of a point of noise.',
    )
  }

  return {
    actions,
    best,
    chosen: chosenEv,
    evLossDollars,
    evLossBb: toBb(evLossDollars, bb),
    grade: gradeFor(toBb(evLossDollars, bb)),
    approximate,
    villains: live.map((v) => v.seatIndex),
    notes,
  }
}

/**
 * EV of betting or raising to `to`.
 *
 * Fold equity per villain comes from replaying their own decision function on the
 * node they would face, combo by combo, weighted by the range they are actually
 * holding. That is the number a live player is really estimating when they ask
 * "will this guy fold", and it is why the same bet is correct against one
 * opponent and a donation against another.
 */
function evaluateAggression(
  state: HandState,
  heroSeat: number,
  heroCards: readonly [Card, Card],
  villains: readonly VillainModel[],
  to: number,
  equityAgainst: (ranges: readonly ComboWeights[], applyRealisation: boolean) => number,
  trials: number,
  seed: number,
): { ev: number; equity: number; foldEquity: number } {
  const hero = seatAt(state, heroSeat)
  const heroInvest = to - hero.committed
  const pot = state.pot

  // Hero's bet, then each villain's decision against it. The reducer normalises
  // bet against raise from the state, so either word works here.
  const afterBet = applyAction(state, { type: 'raise', to }).state

  const responses = villains.map((v) => villainResponse(afterBet, v, to))

  // Everyone folds: hero wins the pot as it stood.
  let pAllFold = 1
  for (const r of responses) pAllFold *= r.fold

  // Enumerate which villains continue. Capped so the enumeration stays cheap;
  // beyond three villains the dominant terms are all-fold and one-caller anyway.
  const n = Math.min(responses.length, 3)
  let ev = pAllFold * pot
  let equitySum = 0
  let equityWeight = 0

  const subsets = 1 << n
  for (let mask = 1; mask < subsets; mask++) {
    let p = 1
    const continuing: ComboWeights[] = []
    let called = 0
    for (let i = 0; i < n; i++) {
      const r = responses[i]!
      if (mask & (1 << i)) {
        p *= r.continueProb
        continuing.push(r.continuingRange)
        called += r.amountCalled
      } else {
        p *= r.fold
      }
    }
    // Villains beyond the third are assumed to fold, which is the common case and
    // keeps the estimate conservative rather than optimistic.
    for (let i = n; i < responses.length; i++) p *= responses[i]!.fold
    if (p <= 1e-6) continue
    const eq = equityAgainst(continuing, true)
    const finalPot = pot + heroInvest + called
    ev += p * (eq * finalPot - heroInvest)
    equitySum += p * eq
    equityWeight += p
  }

  return {
    ev,
    equity: equityWeight > 0 ? equitySum / equityWeight : 0,
    foldEquity: pAllFold,
  }
}

interface Response {
  fold: number
  continueProb: number
  continuingRange: ComboWeights
  amountCalled: number
}

/** How a villain responds to hero's bet, combo by combo. */
function villainResponse(afterBet: HandState, v: VillainModel, heroTo: number): Response {
  const seat = seatAt(afterBet, v.seatIndex)
  // Hypothetical: it is this villain's turn, facing hero's bet.
  const hypothetical: HandState = { ...afterBet, actingSeat: v.seatIndex }
  const node = buildNode(hypothetical, v.seatIndex)
  const analysis = node.board.length >= 3 ? analyseBoard(node.board) : null
  const ctx = { node, profile: v.profile, mode: v.mode, analysis }

  const continuing = new Float32Array(NUM_COMBOS)
  let foldWeight = 0
  let continueWeight = 0
  let total = 0

  for (let ci = 0; ci < NUM_COMBOS; ci++) {
    const w = v.range[ci]!
    if (w <= 0) continue
    total += w
    const dist = actionDistribution(ci, ctx)
    const pFold = dist.fold
    // A raise still means they are in the pot, so it counts as continuing. This
    // understates hero's risk in a spot where the villain raises often, which the
    // UI flags rather than papers over.
    const pContinue = dist.call + aggressionProb(dist) + dist.check
    foldWeight += w * pFold
    continueWeight += w * pContinue
    continuing[ci] = w * pContinue
  }

  if (total <= 0) {
    return { fold: 1, continueProb: 0, continuingRange: continuing, amountCalled: 0 }
  }
  const amountCalled = Math.min(seat.stack + seat.committed, heroTo) - seat.committed
  return {
    fold: foldWeight / total,
    continueProb: continueWeight / total,
    continuingRange: continuing,
    amountCalled: Math.max(0, amountCalled),
  }
}

/**
 * Candidate sizes, kept inside the game being modelled.
 *
 * All in is only offered when it is within about three pots. Deep stacked in a
 * small pot it is arithmetically fine to jam twenty times the pot with a monster
 * against opponents who call too much, and the scorer will happily say so, but no
 * live player has that option in their repertoire and presenting it as the best
 * play teaches a size rather than a skill. Overbets up to three times the pot stay
 * available, which covers the aggression a real game contains.
 */
const MAX_OVERBET_POTS = 3

function defaultRaiseSizes(
  state: HandState,
  min: number,
  max: number,
): { sizes: number[]; cappedAllIn: boolean } {
  const hero = seatAt(state, state.actingSeat!)
  const toCall = Math.max(0, state.currentBet - hero.committed)
  const potAfterCall = state.pot + toCall
  const fractions = state.board.length === 0 ? [1, 1.5, 2.5] : [0.33, 0.5, 0.75, 1, 1.5]
  const out: number[] = []
  for (const f of fractions) {
    const to = Math.round(state.currentBet + f * potAfterCall)
    if (to >= min && to <= max) out.push(to)
  }
  const allInOverPots = potAfterCall > 0 ? (max - hero.committed) / potAfterCall : Infinity
  const cappedAllIn = allInOverPots > MAX_OVERBET_POTS && out.length > 0
  if (!cappedAllIn) out.push(max)
  if (out.length === 0) out.push(min)
  return { sizes: out, cappedAllIn }
}

const dedupe = (xs: readonly number[]): number[] => [...new Set(xs)].sort((a, b) => a - b)

function matchAction(actions: readonly ActionEv[], chosen: Action): ActionEv | null {
  for (const a of actions) {
    if (a.action.type === chosen.type && a.action.to === chosen.to) return a
  }
  // A bet or raise at a size that was not among the candidates.
  if (chosen.type === 'bet' || chosen.type === 'raise') {
    let closest: ActionEv | null = null
    let bestGap = Infinity
    for (const a of actions) {
      if (a.action.type !== 'bet' && a.action.type !== 'raise') continue
      const gap = Math.abs((a.action.to ?? 0) - (chosen.to ?? 0))
      if (gap < bestGap) {
        bestGap = gap
        closest = a
      }
    }
    return closest
  }
  // Call and check are interchangeable when the price is zero.
  for (const a of actions) {
    if ((chosen.type === 'call' && a.action.type === 'check') || (chosen.type === 'check' && a.action.type === 'call')) {
      return a
    }
  }
  return null
}

/**
 * The river betting rule from section 3 of the session review, as an exact
 * algebraic check rather than a simulation:
 *
 *   EV(bet) - EV(check) = f*P*(1 - w_f) + c*B*(2*w_c - 1)
 *
 * The first term is never negative, so betting beats checking whenever you hold
 * the best hand more than half the time against the range that calls you. Used to
 * validate the general scorer on the one street where it is exact.
 */
export function riverBetVsCheck(opts: {
  pot: number
  bet: number
  /** Probability the villain folds. */
  foldFreq: number
  /** P(hero has the best hand | villain calls). */
  winGivenCall: number
  /** P(hero has the best hand | villain folds). */
  winGivenFold: number
}): { evBet: number; evCheck: number; difference: number } {
  const { pot: P, bet: B, foldFreq: f, winGivenCall: wc, winGivenFold: wf } = opts
  const c = 1 - f
  const evCheck = P * (f * wf + c * wc)
  const evBet = f * P + c * (wc * (P + B) - (1 - wc) * B)
  return { evBet, evCheck, difference: f * P * (1 - wf) + c * B * (2 * wc - 1) }
}
