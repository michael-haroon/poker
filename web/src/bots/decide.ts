/**
 * The bot decision function: given one specific holding and a public node, what
 * is the probability distribution over actions?
 *
 * This is the load-bearing design choice of the whole app. Because it returns a
 * distribution rather than an action, and because it is pure and depends only on
 * public information plus the combo:
 *
 *   - The controller samples from it to play, with a seeded RNG.
 *   - The range tracker gets P(observed action | combo) for exact Bayesian
 *     updating, so a villain's true range at any node is bookkeeping rather than
 *     a heuristic guess.
 *   - The action scorer calls it on hypothetical hero bets to get per-combo fold
 *     probabilities, so fold equity comes from the same model the bot plays with.
 *
 * If those three ever disagree, the scores the app shows are fiction. Sharing one
 * function is what prevents that.
 */

import { analyseBoard, bucketOf, hasDraw, DrawFlag, type BoardAnalysis } from '../engine/board'
import { CLASS_INFO, classOfCombo, type ComboIndex } from '../engine/hand-classes'
import { cachedPercentileRank } from '../engine/ranking'
import type { Action } from '../engine/state/types'
import { multipliersFor, type Mode } from './modes'
import type { DecisionNode } from './node'
import type { PosGroup } from '../engine/positions'
import { BUCKET_STRENGTH, type Profile } from './profile'
import { CBET_SHAPE, DONK_SHAPE, RAISE_WEIGHT, sizeOptions, type SizedOption } from './sizing'

export interface ActionDist {
  fold: number
  check: number
  call: number
  /** Bet or raise targets as total committed this street. */
  bets: readonly SizedOption[]
  /** Plain-language notes on why, shown in the review screen and dev inspector. */
  reasons: readonly string[]
}

const EMPTY_DIST: ActionDist = { fold: 0, check: 1, call: 0, bets: [], reasons: [] }

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)
const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x)

/**
 * Logistic band around a range boundary. Returns ~1 for hands well inside it.
 *
 * Two corrections make the realised frequency equal the parameter, which the
 * whole player-type model depends on: if a profile says "raises 5% of hands" and
 * the bot raises 9%, the ground-truth label the user is scored against is a lie.
 *
 * First, the fuzz is proportional to range width rather than absolute. With an
 * absolute fuzz `s` the integral over all hands has a floor of `s * ln 2`, so at
 * s = 0.09 a rock with a 4% raising range would raise 9% of hands.
 *
 * Second, the threshold is calibrated so the integral over a uniform rank equals
 * the requested width exactly. A plain logistic leaks mass at both tails, which
 * cost the widest ranges about 4 points.
 *
 * `softness` reads as "boundary fuzz as a fraction of range width".
 */
function inRange(rank: number, width: number, softness: number): number {
  if (width <= 0) return 0
  if (width >= 1) return 1
  const s = Math.max(1e-5, softness * width)
  return 1 / (1 + Math.exp((rank - calibrate(width, s)) / s))
}

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x))

/** Integral over rank in [0,1] of the logistic with threshold w and scale s. */
function logisticMass(w: number, s: number): number {
  return s * (softplus(w / s) - softplus((w - 1) / s))
}

/** log(1 + e^x), stable for large |x|. */
function softplus(x: number): number {
  return x > 30 ? x : x < -30 ? Math.exp(x) : Math.log1p(Math.exp(x))
}

const calibrationCache = new Map<number, number>()

/**
 * The threshold whose logistic integrates to `target`. Newton converges in two
 * or three steps because the mass function is smooth and monotone in w.
 */
function calibrate(target: number, s: number): number {
  const key = Math.round(target * 4096) * 8192 + Math.round(s * 4096)
  const hit = calibrationCache.get(key)
  if (hit !== undefined) return hit
  let w = target
  for (let i = 0; i < 6; i++) {
    const mass = logisticMass(w, s)
    const slope = sigmoid(w / s) - sigmoid((w - 1) / s)
    if (slope < 1e-9) break
    const step = (target - mass) / slope
    w += step
    if (Math.abs(step) < 1e-6) break
  }
  if (calibrationCache.size > 20000) calibrationCache.clear()
  calibrationCache.set(key, w)
  return w
}

export interface DecisionContext {
  node: DecisionNode
  profile: Profile
  mode: Mode
  /** Board analysis for the current street; null preflop. Must exclude hero's cards. */
  analysis: BoardAnalysis | null
}

/** Build a context, computing and caching the board analysis. */
export function makeContext(node: DecisionNode, profile: Profile, mode: Mode): DecisionContext {
  const analysis = node.board.length >= 3 ? analyseBoard(node.board) : null
  return { node, profile, mode, analysis }
}

/**
 * The entry width actually in force for a position, after positional-awareness
 * flattening and the mode multiplier. A player with low positional awareness
 * plays close to the same range everywhere, so their EP frequency is pulled
 * toward their table average rather than sitting at the EP parameter.
 */
export function effectiveVpip(profile: Profile, posGroup: PosGroup, mode: Mode = 'steady'): number {
  const pf = profile.preflop
  const aware = pf.positionalAwareness
  const flat = avg(Object.values(pf.vpip))
  return clamp01((aware * pf.vpip[posGroup] + (1 - aware) * flat) * multipliersFor(mode).vpip)
}

/** The raise-first width in force for a position, same blending as effectiveVpip. */
export function effectivePfr(profile: Profile, posGroup: PosGroup, mode: Mode = 'steady'): number {
  const pf = profile.preflop
  const aware = pf.positionalAwareness
  const flat = avg(Object.values(pf.pfr))
  return clamp01((aware * pf.pfr[posGroup] + (1 - aware) * flat) * multipliersFor(mode).pfr)
}

export function actionDistribution(combo: ComboIndex, ctx: DecisionContext): ActionDist {
  const { node } = ctx
  if (!node.legal.canFold && !node.legal.canCheck && !node.legal.canCall && !node.legal.canBet && !node.legal.canRaise) {
    return EMPTY_DIST
  }
  const dist = node.street === 'preflop' ? preflopDist(combo, ctx) : postflopDist(combo, ctx)
  return legalise(dist, ctx)
}

// ---------------------------------------------------------------------------
// Preflop
// ---------------------------------------------------------------------------

function preflopDist(combo: ComboIndex, ctx: DecisionContext): ActionDist {
  const { node, profile } = ctx
  const pf = profile.preflop
  const m = multipliersFor(ctx.mode)
  const rank = cachedPercentileRank({ bias: pf.handBias })[classOfCombo(combo)]!
  const info = CLASS_INFO[classOfCombo(combo)]!
  const soft = pf.edgeSoftness
  const reasons: string[] = []

  // Positional awareness blends the position-specific frequency toward a flat
  // average: a maniac plays the same range from every seat.
  const aware = pf.positionalAwareness
  const flatVpip = avg(Object.values(pf.vpip))
  const flatPfr = avg(Object.values(pf.pfr))
  const vpip = clamp01((aware * pf.vpip[node.posGroup] + (1 - aware) * flatVpip) * m.vpip)
  const pfr = clamp01((aware * pf.pfr[node.posGroup] + (1 - aware) * flatPfr) * m.pfr)

  /**
   * Price awareness. The amount to call as a share of the pot is the universal
   * signal: it reads the same for a 3bb open and for a shove, and it is the
   * quantity a live player actually feels. Without it, a min-3-bet and an
   * all-in drew identical responses, which made every 3-bet size score the same.
   */
  const callRatio = node.facingBet / Math.max(node.bb, node.pot)
  const priceFactor = 1 / (1 + pf.priceSensitivity * Math.max(0, callRatio - 0.3) * 2.2)

  // --- Facing a 3-bet or worse ---------------------------------------------
  if (node.raisesBefore >= 2) {
    // A player who opened with width `pfr` and folds X% to a 3-bet continues
    // with the top (1 - X) of that opening range. Deriving it this way keeps
    // foldTo3Bet directly readable off the table, which is the point.
    const opened = Math.max(pfr, 0.02)
    const shrink = node.raisesBefore >= 3 ? 0.35 : 1
    const continueWidth = clamp01(opened * (1 - pf.foldTo3Bet) * shrink * priceFactor)
    const reraiseWidth = Math.min(continueWidth, pf.fourBet * m.reraise * shrink)
    const pReraise = inRange(rank, reraiseWidth, soft)
    const pContinue = Math.max(inRange(rank, continueWidth, soft), pReraise)
    reasons.push(
      node.raisesBefore >= 3
        ? 'facing a 4-bet: only the very top continues'
        : `folds ${(pf.foldTo3Bet * 100) | 0}% to 3-bets`,
    )
    if (priceFactor < 0.75) reasons.push('tightens further against a large re-raise')
    return {
      fold: clamp01(1 - pContinue),
      check: 0,
      call: clamp01(pContinue - pReraise),
      bets: pReraise > 0 ? scaleOptions(threeBetSizes(ctx, combo, reasons), pReraise) : [],
      reasons,
    }
  }

  // --- Facing a single raise ------------------------------------------------
  if (node.raisesBefore === 1) {
    const continueWidth = clamp01(pf.coldCall * priceFactor * m.vpip)
    let threeBetWidth = pf.threeBet * m.reraise
    if (node.callersAfterRaise > 0) threeBetWidth *= 1 + pf.squeeze
    threeBetWidth = clamp01(threeBetWidth)

    let pThreeBet = inRange(rank, threeBetWidth, soft)
    // Bluff 3-bets come from suited hands with blockers, just outside the value
    // range. This is what makes a competent player's 3-bet range polarised.
    if (pf.threeBetBluff > 0 && info.kind === 'suited' && (info.hiRank === 12 || info.gap <= 2)) {
      const bandLo = threeBetWidth
      const bandHi = threeBetWidth + Math.max(0.04, pf.threeBet * 3)
      if (rank > bandLo && rank < bandHi) {
        pThreeBet = Math.max(pThreeBet, pf.threeBetBluff * 0.45)
        reasons.push('bluff 3-bets suited hands with blockers')
      }
    }
    const pContinue = Math.max(inRange(rank, continueWidth, soft), pThreeBet)
    if (priceFactor < 0.7) {
      reasons.push(`tightens against a raise this big relative to the pot`)
    }
    return {
      fold: clamp01(1 - pContinue),
      check: 0,
      call: clamp01(pContinue - pThreeBet),
      bets: pThreeBet > 0 ? scaleOptions(threeBetSizes(ctx, combo, reasons), pThreeBet) : [],
      reasons,
    }
  }

  // --- Unopened, or limpers ahead ------------------------------------------
  const limpers = node.limpers
  // Limpers sweeten the pot, and a habitual limper widens further behind them.
  const enterWidth = clamp01(vpip * (1 + 0.08 * limpers * pf.limpBehind))
  // Isolating a limper shifts hands from limping to raising. It must not widen
  // the raising range past the entry range: a player who plays 50% of hands
  // cannot raise 66% of them, and letting that happen made aggressive isolators
  // play far more hands than their profile said.
  const rawRaiseWidth = limpers > 0 ? pfr * (0.5 + pf.isoRaise) : pfr
  const raiseWidth = Math.min(enterWidth, clamp01(rawRaiseWidth))

  const pRaise = inRange(rank, raiseWidth, soft)
  const pEnter = Math.max(inRange(rank, enterWidth, soft), pRaise)

  if (limpers > 0) {
    reasons.push(
      pf.isoRaise > 0.5
        ? `isolates limpers (${limpers} in)`
        : `overlimps behind ${limpers} limper${limpers === 1 ? '' : 's'}`,
    )
  }

  const sizes = limpers > 0 ? isoSizes(ctx, combo, reasons) : openSizes(ctx, combo, reasons)

  // The big blind and a straddler can check rather than call.
  if (node.facingBet <= 0) {
    return {
      fold: 0,
      check: clamp01(1 - pRaise),
      call: 0,
      bets: pRaise > 0 ? scaleOptions(sizes, pRaise) : [],
      reasons,
    }
  }

  return {
    fold: clamp01(1 - pEnter),
    check: 0,
    call: clamp01(pEnter - pRaise),
    bets: pRaise > 0 ? scaleOptions(sizes, pRaise) : [],
    reasons,
  }
}

// ---------------------------------------------------------------------------
// Postflop
// ---------------------------------------------------------------------------

function postflopDist(combo: ComboIndex, ctx: DecisionContext): ActionDist {
  const { node, profile, analysis } = ctx
  if (!analysis) throw new Error('postflop decision without board analysis')
  const street = node.street === 'flop' ? 'flop' : node.street === 'turn' ? 'turn' : 'river'
  const params = profile.postflop[street]
  const m = multipliersFor(ctx.mode)
  const bucket = bucketOf(analysis, combo)
  const strength = BUCKET_STRENGTH[bucket]
  /** This exact holding's percentile against every combo on this board. */
  const handStrength = analysis.strength[combo]!
  const wetness = analysis.texture.wetness
  const reasons: string[] = []
  const strongDraw =
    hasDraw(analysis, combo, DrawFlag.FlushDraw) || hasDraw(analysis, combo, DrawFlag.OESD)

  // --- Facing a bet --------------------------------------------------------
  if (node.facingBet > 0) {
    /**
     * Players respond to the price, not to a pot fraction. A bet of nine times
     * the pot and one of twenty both demand about half your equity to call, and
     * both get folded to at similar rates. Expressing size this way also keeps the
     * response unbounded: an earlier version multiplied a pot fraction and clamped
     * it, which left a station folding 18.7% to a half-pot bet and 20.6% to a bet
     * nine times the pot. Flat, and badly wrong: the trainer was recommending
     * twelve-times-pot overshoves as the best play because nobody ever folded.
     */
    const needed = node.facingBet / Math.max(node.bb, node.pot + node.facingBet)
    // A half-pot bet demands 25%. Everything beyond that is pressure.
    const pressure = Math.max(0, (needed - 0.25) / 0.25)
    let fold = params.foldToBet[bucket] * (1 + params.betSizeSensitivity * pressure * 1.6) * m.foldToBet

    // Station-ness: a made pair or a real draw becomes almost unfoldable. It is
    // stickiness rather than an inability to do arithmetic, so it fades as the
    // price worsens. The defining station error is calling too many ordinary bets,
    // not calling ten times the pot.
    if (params.callDownFactor > 0 && (strength >= 0.3 || strongDraw)) {
      fold *= 1 - params.callDownFactor / (1 + pressure * 1.5)
      if (params.callDownFactor > 0.5 && pressure < 0.5) reasons.push('will not fold a pair to one bet')
    }

    // Price floor: when a bet demands more equity than the hand can plausibly
    // have, even the loosest player folds most of the time. handStrength is this
    // holding's percentile against every combo on the board, which tracks equity
    // closely enough to set a floor with.
    const shortfall = needed - handStrength
    if (shortfall > 0) {
      const floor = clamp01(shortfall * 2.5) * clamp01(0.4 + 0.6 * pressure)
      if (floor > fold) fold = floor
    }
    // Marginal made hands fold more on wet boards, draws fold less.
    if (strongDraw) fold *= 1 - 0.25 * wetness
    else if (strength >= 0.3 && strength <= 0.7) fold *= 1 + 0.3 * wetness

    // Bluff-raising is its own tendency: plenty of players bluff-bet when checked
    // to but only ever raise with a hand. Unset, it follows the bluffing tendency.
    const raiseBluff = params.raiseBluffFreq ?? params.bluffFreq
    let raise = params.raiseVsBet * RAISE_WEIGHT[bucket] * m.aggression
    if (bucket === 'air' || bucket === 'weakDraw') raise *= raiseBluff * m.bluff
    // Raising a draw is a semi-bluff, so it belongs to the bluffing tendency too.
    // Without this a rock check-raises flush draws, which flatly contradicts the
    // read the app is teaching: when a passive player raises, believe them.
    else if (bucket === 'strongDraw') raise *= 0.3 + 0.7 * raiseBluff * m.bluff
    else {
      // Within a made-hand bucket, a value raise concentrates on the top of it.
      // Bucket alone cannot express that: on K-7-2 there are 120 top-pair combos
      // and 174 middle-pair combos against 36 sets, so raw combinatorics would
      // put most of a rock's raising weight on one pair and destroy the read. The
      // playbook's own worked example puts a rock's check-raising range at sets,
      // two pair, overpairs and ace-king, and explicitly not middle pair.
      // Selectivity follows the bluffing tendency: players who never bluff also
      // do not raise thin.
      const selectivity = 2 + 8 * (1 - clamp01(raiseBluff * m.bluff))
      raise *= Math.pow(handStrength, selectivity)
    }
    if (!node.inPosition) raise *= params.checkRaise
    raise = clamp01(raise)

    fold = clamp(fold, 0, 1 - raise)
    if (params.raiseVsBet < 0.1 && (bucket === 'nuts' || bucket === 'twoPairPlus')) {
      reasons.push('passive: a raise here means a big hand')
    } else if (raiseBluff < 0.05) {
      reasons.push('never raises without a hand')
    }
    if (!node.inPosition && params.checkRaise > 1) reasons.push('checks strong hands to check-raise')
    if (pressure > 0.4 && params.betSizeSensitivity > 0.6) reasons.push('folds more to an overbet')

    return {
      fold,
      check: 0,
      call: clamp01(1 - fold - raise),
      bets: raise > 0 ? scaleOptions(raiseSizes(ctx, params.raiseSize, strength, reasons), raise) : [],
      reasons,
    }
  }

  // --- Checked to, or first to act -----------------------------------------
  let betProb: number
  if (node.wasAggressor) {
    betProb = params.cbet * CBET_SHAPE[bucket]
    if (node.betPreviousStreet && street !== 'flop') {
      betProb *= params.barrel
      reasons.push(`barrels the ${street} ${(params.barrel * 100) | 0}% of the time`)
    } else {
      reasons.push(`continuation bets ${(params.cbet * 100) | 0}% of flops`)
    }
  } else if (node.facingPreviousAggressor && !node.inPosition) {
    betProb = params.donk * DONK_SHAPE[bucket]
    if (params.donk > 0.15) reasons.push('leads into the previous aggressor')
  } else {
    betProb = params.betWhenCheckedTo[bucket]
  }

  betProb *= m.aggression
  if (bucket === 'air' || bucket === 'weakDraw') {
    betProb *= params.bluffFreq * m.bluff
    if (params.bluffFreq < 0.15) reasons.push('never bluffs: a bet means a hand')
  }
  if (bucket === 'nuts' || bucket === 'twoPairPlus') betProb *= 1 - params.slowplay

  // Texture: bluffing into a wet board is worse, value betting it is better.
  if (strength < 0.3) betProb *= 1 - 0.35 * wetness
  else betProb *= 1 + 0.15 * wetness

  // Stabbing: some players bet almost anything once everyone has checked to
  // them, reading the checks as weakness. It is a floor on betting, not a
  // multiplier on bluffing, because the trait is about the spot rather than the
  // hand. It applies to every holding (a stabber who checked back top pair would
  // make their checks the strong part of their range), and monsters still keep
  // their slowplay share.
  const stab = params.stabWhenCheckedAround ?? 0
  if (stab > 0 && node.checkedAround) {
    const floor = bucket === 'nuts' || bucket === 'twoPairPlus' ? stab * (1 - params.slowplay) : stab
    betProb = Math.max(betProb, floor)
    reasons.push('bets when everyone checks to them')
  }

  betProb = clamp01(betProb)

  return {
    fold: 0,
    check: clamp01(1 - betProb),
    call: 0,
    bets: betProb > 0 ? scaleOptions(raiseSizes(ctx, params.betSize, strength, reasons), betProb) : [],
    reasons,
  }
}

// ---------------------------------------------------------------------------
// Size helpers
// ---------------------------------------------------------------------------

function preflopStrength(combo: ComboIndex, ctx: DecisionContext): number {
  const rank = cachedPercentileRank({ bias: ctx.profile.preflop.handBias })[classOfCombo(combo)]!
  return clamp01(1 - rank * 3) // top third of hands maps onto 0..1
}

function openSizes(ctx: DecisionContext, combo: ComboIndex, reasons: string[]): SizedOption[] {
  const m = multipliersFor(ctx.mode)
  return sizeOptions(ctx.profile.preflop.openSize, ctx.node, {
    strength: preflopStrength(combo, ctx),
    sizeTell: ctx.profile.preflop.handBias.suited !== undefined ? 0.15 : 0.15,
    sizingMult: m.sizing,
  })
}

function isoSizes(ctx: DecisionContext, combo: ComboIndex, reasons: string[]): SizedOption[] {
  const m = multipliersFor(ctx.mode)
  return sizeOptions(ctx.profile.preflop.isoSize, ctx.node, {
    strength: preflopStrength(combo, ctx),
    sizeTell: 0.15,
    sizingMult: m.sizing,
    limpers: ctx.node.limpers,
  })
}

function threeBetSizes(ctx: DecisionContext, combo: ComboIndex, reasons: string[]): SizedOption[] {
  const m = multipliersFor(ctx.mode)
  return sizeOptions(ctx.profile.preflop.threeBetSize, ctx.node, {
    strength: preflopStrength(combo, ctx),
    sizeTell: 0.1,
    sizingMult: m.sizing,
    multipleOfCurrentBet: true,
  })
}

function raiseSizes(
  ctx: DecisionContext,
  dist: Profile['postflop']['flop']['betSize'],
  strength: number,
  reasons: string[],
): SizedOption[] {
  const street = ctx.node.street === 'flop' ? 'flop' : ctx.node.street === 'turn' ? 'turn' : 'river'
  const params = ctx.profile.postflop[street]
  const m = multipliersFor(ctx.mode)
  if (params.sizeTell > 0.45) reasons.push('bet size gives away hand strength')
  return sizeOptions(dist, ctx.node, {
    strength,
    sizeTell: params.sizeTell,
    sizingMult: m.sizing,
  })
}

function scaleOptions(options: readonly SizedOption[], total: number): SizedOption[] {
  return options.map((o) => ({ to: o.to, p: o.p * total }))
}

const avg = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)

// ---------------------------------------------------------------------------
// Legality and normalisation
// ---------------------------------------------------------------------------

/**
 * Drop illegal actions and renormalise. Both the player loop and the range
 * tracker call this, so they always agree on what was possible.
 */
function legalise(dist: ActionDist, ctx: DecisionContext): ActionDist {
  const legal = ctx.node.legal
  let fold = legal.canFold ? dist.fold : 0
  let check = legal.canCheck ? dist.check : 0
  let call = legal.canCall ? dist.call : 0
  let bets = legal.canBet || legal.canRaise ? dist.bets.filter((b) => b.to > ctx.node.currentBet) : []

  // A hand that wanted to raise but cannot must still do something: fold if
  // facing a bet, otherwise take the passive line.
  if (bets.length === 0 && dist.bets.length > 0) {
    const spill = dist.bets.reduce((n, b) => n + b.p, 0)
    if (legal.canCall) call += spill
    else if (legal.canCheck) check += spill
    else fold += spill
  }
  if (!legal.canFold && dist.fold > 0) {
    // Cannot fold for free: checking is available by definition.
    check += dist.fold
    fold = 0
  }
  if (!legal.canCall && dist.call > 0) {
    if (legal.canCheck) check += dist.call
    else fold += dist.call
    call = 0
  }
  if (!legal.canCheck && dist.check > 0) {
    if (legal.canCall) call += dist.check
    else fold += dist.check
    check = 0
  }

  let total = fold + check + call
  for (const b of bets) total += b.p
  if (total <= 0) {
    // Should not happen, but never return an unusable distribution.
    if (legal.canCheck) return { fold: 0, check: 1, call: 0, bets: [], reasons: dist.reasons }
    if (legal.canCall) return { fold: 0, check: 0, call: 1, bets: [], reasons: dist.reasons }
    return { fold: 1, check: 0, call: 0, bets: [], reasons: dist.reasons }
  }
  return {
    fold: fold / total,
    check: check / total,
    call: call / total,
    bets: bets.map((b) => ({ to: b.to, p: b.p / total })),
    reasons: dist.reasons,
  }
}

/**
 * P(action | this distribution). The range tracker's likelihood term.
 *
 * Bet and raise sizes must match exactly, which is safe because both the play
 * loop and the tracker read sizes from the same deduplicated option list.
 */
export function probabilityOf(dist: ActionDist, action: Action): number {
  switch (action.type) {
    case 'fold':
      return dist.fold
    case 'check':
      return dist.check
    case 'call':
      return dist.call
    case 'bet':
    case 'raise': {
      const to = action.to
      if (to === undefined) return 0
      let p = 0
      for (const b of dist.bets) if (b.to === to) p += b.p
      return p
    }
    default:
      return 0
  }
}

/** Total probability this distribution puts on betting or raising at all. */
export const aggressionProb = (dist: ActionDist): number =>
  dist.bets.reduce((n, b) => n + b.p, 0)

/** Sample an action from a distribution. */
export function sampleAction(dist: ActionDist, u: number): Action {
  let acc = dist.fold
  if (u < acc) return { type: 'fold' }
  acc += dist.check
  if (u < acc) return { type: 'check' }
  acc += dist.call
  if (u < acc) return { type: 'call' }
  for (const b of dist.bets) {
    acc += b.p
    if (u < acc) return { type: 'raise', to: b.to }
  }
  // Numerical slack: fall back to the most likely passive action.
  if (dist.check > 0) return { type: 'check' }
  if (dist.call > 0) return { type: 'call' }
  if (dist.bets.length > 0) return { type: 'raise', to: dist.bets[dist.bets.length - 1]!.to }
  return { type: 'fold' }
}
