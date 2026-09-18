/**
 * The five archetype presets, encoding section 8 of
 * study/2026-09-14-session-review.md ("The player-type playbook").
 *
 * The behavioural signatures are what make each type identifiable, and they are
 * deliberately the ones the playbook says to look for:
 *
 *   LP      limps constantly, calls raises, calls down, almost never raises
 *   MANIAC  raises everything, folds nothing, no positional curve
 *   LAG     aggressive but structured: folds to 3-bets, sizes purposefully
 *   TP      few hands, checks and calls, folds to aggression, raises only nuts
 *   TAG     few hands, raises when involved, consistent sizings, does not pay off
 *
 * Positional VPIP curves for the structured types are anchored to the playbook's
 * live opening ranges: UTG ~10-12%, LJ/HJ ~15-18%, CO ~25%, BTN ~40%, SB ~20%.
 */

import type { Bucket } from '../engine/board'
import type { HandBias } from '../engine/ranking'
import {
  fillBuckets,
  type Archetype,
  type PostflopStreetParams,
  type PreflopParams,
  type Profile,
  type SizeDist,
  type StreetPF,
} from './profile'

const pf = (kind: 'pot-fraction' | 'bb', options: readonly { v: number; p: number }[]): SizeDist => ({
  kind,
  options,
})

// ---------------------------------------------------------------------------
// Hand-selection biases. What each type reaches for beyond raw equity.
// ---------------------------------------------------------------------------

/** Stations chase suits and aces: "any suited, any ace" is the instinct. */
const BIAS_STATION: HandBias = { suited: 0.05, ace: 0.035, connected: 0.02, pair: 0.01 }
/** Maniacs barely discriminate; a mild preference for anything that looks fun. */
const BIAS_MANIAC: HandBias = { suited: 0.03, connected: 0.025, ace: 0.02, highCard: 0.01 }
/** Competent players roughly follow a chart: broadways, pairs, suited playability. */
const BIAS_STRUCTURED: HandBias = { broadway: 0.05, pair: 0.022, suited: 0.014, offsuitTrash: -0.05 }
/** Rocks want big cards and pairs and little else. */
const BIAS_ROCK: HandBias = { broadway: 0.06, pair: 0.035, suited: 0.01, offsuitTrash: -0.07 }

// ---------------------------------------------------------------------------
// Postflop parameter builders.
// ---------------------------------------------------------------------------

interface StreetSpec {
  cbet: number
  barrel: number
  donk: number
  raiseVsBet: number
  checkRaise: number
  foldToBet: Record<Bucket, number>
  betSizeSensitivity: number
  betWhenCheckedTo: Record<Bucket, number>
  betSize: SizeDist
  raiseSize: SizeDist
  bluffFreq: number
  slowplay: number
  callDownFactor: number
  sizeTell: number
}

const street = (s: StreetSpec): PostflopStreetParams => ({ ...s })

// --- Loose-passive station -------------------------------------------------
// "Never bluff; they don't fold, so a bluff is just a donation." Their rare
// raise is the most reliable signal at the table, so raiseVsBet is tiny and
// concentrated in the nuts.

const LP_FOLD: Record<Bucket, number> = {
  air: 0.55,
  weakDraw: 0.3,
  strongDraw: 0.1,
  weakPair: 0.12,
  midPair: 0.06,
  topPair: 0.02,
  overpair: 0.01,
  twoPairPlus: 0.01,
  nuts: 0,
}

const LP_BET: Record<Bucket, number> = {
  air: 0.03,
  weakDraw: 0.05,
  strongDraw: 0.12,
  weakPair: 0.12,
  midPair: 0.18,
  topPair: 0.3,
  overpair: 0.35,
  twoPairPlus: 0.45,
  nuts: 0.5,
}

const LP_STREET = (mult: number): PostflopStreetParams =>
  street({
    cbet: 0.22 * mult,
    barrel: 0.5,
    donk: 0.08,
    raiseVsBet: 0.05,
    checkRaise: 0.5,
    foldToBet: scale(LP_FOLD, 1),
    betSizeSensitivity: 0.12,
    betWhenCheckedTo: scale(LP_BET, mult),
    betSize: pf('pot-fraction', [
      { v: 0.25, p: 0.35 },
      { v: 0.33, p: 0.3 },
      { v: 0.5, p: 0.25 },
      { v: 0.75, p: 0.1 },
    ]),
    raiseSize: pf('pot-fraction', [
      { v: 0.5, p: 0.5 },
      { v: 0.75, p: 0.35 },
      { v: 1, p: 0.15 },
    ]),
    bluffFreq: 0.15,
    slowplay: 0.25,
    callDownFactor: 0.85,
    sizeTell: 0.55,
  })

// --- Maniac ----------------------------------------------------------------
// An ATM with the variance dial turned up. Bets everything, folds almost nothing.

const MANIAC_FOLD: Record<Bucket, number> = {
  air: 0.4,
  weakDraw: 0.2,
  strongDraw: 0.05,
  weakPair: 0.15,
  midPair: 0.08,
  topPair: 0.03,
  overpair: 0.02,
  twoPairPlus: 0.01,
  nuts: 0,
}

const MANIAC_BET: Record<Bucket, number> = {
  air: 0.5,
  weakDraw: 0.6,
  strongDraw: 0.75,
  weakPair: 0.55,
  midPair: 0.6,
  topPair: 0.75,
  overpair: 0.8,
  twoPairPlus: 0.82,
  nuts: 0.8,
}

const MANIAC_STREET = (mult: number): PostflopStreetParams =>
  street({
    cbet: 0.85,
    barrel: 0.9,
    donk: 0.35,
    raiseVsBet: 0.3,
    checkRaise: 1,
    foldToBet: scale(MANIAC_FOLD, 1),
    betSizeSensitivity: 0.15,
    betWhenCheckedTo: scale(MANIAC_BET, mult),
    betSize: pf('pot-fraction', [
      { v: 0.5, p: 0.15 },
      { v: 0.75, p: 0.3 },
      { v: 1, p: 0.35 },
      { v: 1.5, p: 0.2 },
    ]),
    raiseSize: pf('pot-fraction', [
      { v: 1, p: 0.4 },
      { v: 1.5, p: 0.35 },
      { v: 2.5, p: 0.25 },
    ]),
    bluffFreq: 1,
    slowplay: 0.05,
    callDownFactor: 0.6,
    sizeTell: 0.1,
  })

// --- Competent loose-aggressive --------------------------------------------
// Aggression with structure. The one type the playbook says to fold more against.

const LAG_FOLD: Record<Bucket, number> = {
  air: 0.84,
  weakDraw: 0.6,
  strongDraw: 0.18,
  weakPair: 0.6,
  midPair: 0.42,
  topPair: 0.12,
  overpair: 0.05,
  twoPairPlus: 0.02,
  nuts: 0,
}

const LAG_BET: Record<Bucket, number> = {
  air: 0.32,
  weakDraw: 0.4,
  strongDraw: 0.62,
  weakPair: 0.3,
  midPair: 0.42,
  topPair: 0.68,
  overpair: 0.75,
  twoPairPlus: 0.78,
  nuts: 0.72,
}

const LAG_STREET = (mult: number): PostflopStreetParams =>
  street({
    cbet: 0.68,
    barrel: 0.72,
    donk: 0.12,
    raiseVsBet: 0.2,
    checkRaise: 0.9,
    foldToBet: scale(LAG_FOLD, 1),
    betSizeSensitivity: 0.7,
    betWhenCheckedTo: scale(LAG_BET, mult),
    betSize: pf('pot-fraction', [
      { v: 0.33, p: 0.25 },
      { v: 0.5, p: 0.3 },
      { v: 0.66, p: 0.3 },
      { v: 1, p: 0.15 },
    ]),
    raiseSize: pf('pot-fraction', [
      { v: 0.75, p: 0.35 },
      { v: 1, p: 0.4 },
      { v: 1.5, p: 0.25 },
    ]),
    bluffFreq: 0.8,
    slowplay: 0.15,
    callDownFactor: 0.06,
    sizeTell: 0.2,
  })

// --- Tight-passive rock ----------------------------------------------------
// "They have it. They always have it." Folds to aggression, raises only the nuts.

const TP_FOLD: Record<Bucket, number> = {
  air: 0.88,
  weakDraw: 0.62,
  strongDraw: 0.3,
  weakPair: 0.6,
  midPair: 0.42,
  topPair: 0.15,
  overpair: 0.06,
  twoPairPlus: 0.02,
  nuts: 0,
}

const TP_BET: Record<Bucket, number> = {
  air: 0.03,
  weakDraw: 0.06,
  strongDraw: 0.15,
  weakPair: 0.12,
  midPair: 0.2,
  topPair: 0.4,
  overpair: 0.5,
  twoPairPlus: 0.6,
  nuts: 0.62,
}

const TP_STREET = (mult: number): PostflopStreetParams =>
  street({
    cbet: 0.32,
    barrel: 0.5,
    donk: 0.05,
    raiseVsBet: 0.06,
    checkRaise: 0.6,
    foldToBet: scale(TP_FOLD, 1),
    betSizeSensitivity: 0.5,
    betWhenCheckedTo: scale(TP_BET, mult),
    betSize: pf('pot-fraction', [
      { v: 0.33, p: 0.3 },
      { v: 0.5, p: 0.4 },
      { v: 0.75, p: 0.3 },
    ]),
    raiseSize: pf('pot-fraction', [
      { v: 0.75, p: 0.4 },
      { v: 1, p: 0.45 },
      { v: 1.5, p: 0.15 },
    ]),
    bluffFreq: 0.06,
    slowplay: 0.2,
    callDownFactor: 0.2,
    sizeTell: 0.6,
  })

// --- Tight-aggressive reg --------------------------------------------------

const TAG_FOLD: Record<Bucket, number> = {
  air: 0.82,
  weakDraw: 0.55,
  strongDraw: 0.2,
  weakPair: 0.55,
  midPair: 0.35,
  topPair: 0.1,
  overpair: 0.04,
  twoPairPlus: 0.015,
  nuts: 0,
}

const TAG_BET: Record<Bucket, number> = {
  air: 0.2,
  weakDraw: 0.3,
  strongDraw: 0.55,
  weakPair: 0.25,
  midPair: 0.38,
  topPair: 0.65,
  overpair: 0.72,
  twoPairPlus: 0.75,
  nuts: 0.7,
}

const TAG_STREET = (mult: number): PostflopStreetParams =>
  street({
    cbet: 0.58,
    barrel: 0.62,
    donk: 0.06,
    raiseVsBet: 0.15,
    checkRaise: 0.8,
    foldToBet: scale(TAG_FOLD, 1),
    betSizeSensitivity: 0.85,
    betWhenCheckedTo: scale(TAG_BET, mult),
    betSize: pf('pot-fraction', [
      { v: 0.33, p: 0.3 },
      { v: 0.5, p: 0.35 },
      { v: 0.66, p: 0.25 },
      { v: 1, p: 0.1 },
    ]),
    raiseSize: pf('pot-fraction', [
      { v: 0.75, p: 0.4 },
      { v: 1, p: 0.4 },
      { v: 1.5, p: 0.2 },
    ]),
    bluffFreq: 0.5,
    slowplay: 0.18,
    callDownFactor: 0.1,
    sizeTell: 0.25,
  })

function scale(r: Record<Bucket, number>, mult: number): Record<Bucket, number> {
  const out = fillBuckets(0)
  for (const k of Object.keys(r) as Bucket[]) out[k] = Math.min(1, r[k] * mult)
  return out
}

/**
 * Betting frequency shrinks on later streets for passive types and holds up for
 * aggressive ones: the multiplier per street captures "does this player keep
 * firing", which is one of the clearest read-generating differences.
 */
function streets(
  builder: (mult: number) => PostflopStreetParams,
  flop: number,
  turn: number,
  river: number,
): Record<StreetPF, PostflopStreetParams> {
  return { flop: builder(flop), turn: builder(turn), river: builder(river) }
}

// ---------------------------------------------------------------------------
// Preflop parameter sets.
// ---------------------------------------------------------------------------

const LP_PREFLOP: PreflopParams = {
  vpip: { EP: 0.5, MP: 0.55, LP: 0.62, SB: 0.55, BB: 0.6 },
  // Almost never raises: PFR is a tiny fraction of VPIP, which is the limp tell.
  pfr: { EP: 0.04, MP: 0.05, LP: 0.07, SB: 0.05, BB: 0.05 },
  limpBehind: 0.85,
  isoRaise: 0.06,
  coldCall: 0.45,
  threeBet: 0.02,
  threeBetBluff: 0,
  foldTo3Bet: 0.45,
  callTo3Bet: 0.2,
  fourBet: 0.008,
  squeeze: 0,
  priceSensitivity: 0.12,
  positionalAwareness: 0.25,
  openSize: pf('bb', [
    { v: 3, p: 0.4 },
    { v: 4, p: 0.35 },
    { v: 5, p: 0.25 },
  ]),
  isoSize: pf('bb', [
    { v: 3, p: 0.5 },
    { v: 4, p: 0.3 },
    { v: 5, p: 0.2 },
  ]),
  threeBetSize: pf('bb', [
    { v: 2.5, p: 0.5 },
    { v: 3, p: 0.5 },
  ]),
  handBias: BIAS_STATION,
  edgeSoftness: 0.3,
}

const MANIAC_PREFLOP: PreflopParams = {
  vpip: { EP: 0.62, MP: 0.66, LP: 0.72, SB: 0.66, BB: 0.7 },
  pfr: { EP: 0.5, MP: 0.54, LP: 0.6, SB: 0.54, BB: 0.5 },
  limpBehind: 0.15,
  isoRaise: 0.8,
  coldCall: 0.55,
  threeBet: 0.2,
  threeBetBluff: 0.6,
  foldTo3Bet: 0.15,
  callTo3Bet: 0.45,
  fourBet: 0.07,
  squeeze: 0.25,
  priceSensitivity: 0.2,
  positionalAwareness: 0.05,
  openSize: pf('bb', [
    { v: 4, p: 0.2 },
    { v: 5, p: 0.3 },
    { v: 6, p: 0.3 },
    { v: 8, p: 0.2 },
  ]),
  isoSize: pf('bb', [
    { v: 6, p: 0.3 },
    { v: 8, p: 0.4 },
    { v: 10, p: 0.3 },
  ]),
  threeBetSize: pf('bb', [
    { v: 3.5, p: 0.3 },
    { v: 4, p: 0.4 },
    { v: 5, p: 0.3 },
  ]),
  handBias: BIAS_MANIAC,
  edgeSoftness: 0.35,
}

const LAG_PREFLOP: PreflopParams = {
  vpip: { EP: 0.28, MP: 0.36, LP: 0.52, SB: 0.38, BB: 0.48 },
  pfr: { EP: 0.24, MP: 0.31, LP: 0.47, SB: 0.33, BB: 0.24 },
  limpBehind: 0.05,
  isoRaise: 0.9,
  coldCall: 0.2,
  threeBet: 0.11,
  threeBetBluff: 0.4,
  foldTo3Bet: 0.62,
  callTo3Bet: 0.09,
  fourBet: 0.035,
  squeeze: 0.35,
  priceSensitivity: 0.88,
  positionalAwareness: 0.9,
  openSize: pf('bb', [
    { v: 2.5, p: 0.3 },
    { v: 3, p: 0.45 },
    { v: 3.5, p: 0.25 },
  ]),
  isoSize: pf('bb', [
    { v: 4, p: 0.3 },
    { v: 5, p: 0.4 },
    { v: 6, p: 0.3 },
  ]),
  threeBetSize: pf('bb', [
    { v: 3, p: 0.35 },
    { v: 3.5, p: 0.4 },
    { v: 4, p: 0.25 },
  ]),
  handBias: BIAS_STRUCTURED,
  edgeSoftness: 0.14,
}

const TP_PREFLOP: PreflopParams = {
  vpip: { EP: 0.12, MP: 0.15, LP: 0.19, SB: 0.15, BB: 0.2 },
  pfr: { EP: 0.04, MP: 0.05, LP: 0.06, SB: 0.04, BB: 0.03 },
  limpBehind: 0.7,
  isoRaise: 0.1,
  coldCall: 0.11,
  threeBet: 0.02,
  threeBetBluff: 0,
  foldTo3Bet: 0.78,
  callTo3Bet: 0.045,
  fourBet: 0.012,
  squeeze: 0,
  priceSensitivity: 0.8,
  positionalAwareness: 0.55,
  openSize: pf('bb', [
    { v: 3, p: 0.35 },
    { v: 4, p: 0.4 },
    { v: 5, p: 0.25 },
  ]),
  isoSize: pf('bb', [
    { v: 4, p: 0.4 },
    { v: 5, p: 0.4 },
    { v: 6, p: 0.2 },
  ]),
  threeBetSize: pf('bb', [
    { v: 3, p: 0.5 },
    { v: 4, p: 0.5 },
  ]),
  handBias: BIAS_ROCK,
  edgeSoftness: 0.12,
}

const TAG_PREFLOP: PreflopParams = {
  // Anchored to the playbook's live opening ranges: UTG 11%, LJ/HJ 17%, CO 25%,
  // BTN 40%, SB 20%. EP averages the three early seats.
  vpip: { EP: 0.13, MP: 0.19, LP: 0.32, SB: 0.22, BB: 0.3 },
  pfr: { EP: 0.11, MP: 0.17, LP: 0.3, SB: 0.2, BB: 0.11 },
  limpBehind: 0.03,
  isoRaise: 0.92,
  coldCall: 0.12,
  threeBet: 0.075,
  threeBetBluff: 0.25,
  foldTo3Bet: 0.68,
  callTo3Bet: 0.06,
  fourBet: 0.028,
  squeeze: 0.25,
  priceSensitivity: 1,
  positionalAwareness: 1,
  openSize: pf('bb', [
    { v: 2.5, p: 0.35 },
    { v: 3, p: 0.45 },
    { v: 3.5, p: 0.2 },
  ]),
  isoSize: pf('bb', [
    { v: 4, p: 0.3 },
    { v: 5, p: 0.45 },
    { v: 6, p: 0.25 },
  ]),
  threeBetSize: pf('bb', [
    { v: 3, p: 0.4 },
    { v: 3.5, p: 0.4 },
    { v: 4, p: 0.2 },
  ]),
  handBias: BIAS_STRUCTURED,
  edgeSoftness: 0.1,
}

// ---------------------------------------------------------------------------
// Assembled archetypes.
// ---------------------------------------------------------------------------

export const ARCHETYPE_PRESETS: Readonly<Record<Archetype, Omit<Profile, 'id' | 'name' | 'avatarSeed'>>> = {
  LP: {
    archetype: 'LP',
    preflop: LP_PREFLOP,
    postflop: streets(LP_STREET, 1, 0.9, 0.8),
    showdown: { wtsd: 0.42, showsBluffs: true },
    gears: { tiltProneness: 0.35, tightenProneness: 0.2, driftRate: 0.02, minDwellHands: 8 },
    buyInBb: 60,
    topUpBelowBb: null,
  },
  MANIAC: {
    archetype: 'MANIAC',
    preflop: MANIAC_PREFLOP,
    postflop: streets(MANIAC_STREET, 1, 1, 0.95),
    showdown: { wtsd: 0.4, showsBluffs: true },
    gears: { tiltProneness: 0.7, tightenProneness: 0.1, driftRate: 0.06, minDwellHands: 5 },
    buyInBb: 100,
    topUpBelowBb: 50,
  },
  LAG: {
    archetype: 'LAG',
    preflop: LAG_PREFLOP,
    postflop: streets(LAG_STREET, 1, 0.95, 0.85),
    showdown: { wtsd: 0.28, showsBluffs: false },
    gears: { tiltProneness: 0.2, tightenProneness: 0.15, driftRate: 0.02, minDwellHands: 12 },
    buyInBb: 150,
    topUpBelowBb: 100,
  },
  TP: {
    archetype: 'TP',
    preflop: TP_PREFLOP,
    postflop: streets(TP_STREET, 1, 0.85, 0.7),
    showdown: { wtsd: 0.24, showsBluffs: false },
    gears: { tiltProneness: 0.25, tightenProneness: 0.4, driftRate: 0.015, minDwellHands: 12 },
    buyInBb: 100,
    topUpBelowBb: null,
  },
  TAG: {
    archetype: 'TAG',
    preflop: TAG_PREFLOP,
    postflop: streets(TAG_STREET, 1, 0.92, 0.8),
    showdown: { wtsd: 0.26, showsBluffs: false },
    gears: { tiltProneness: 0.12, tightenProneness: 0.12, driftRate: 0.012, minDwellHands: 15 },
    buyInBb: 150,
    topUpBelowBb: 100,
  },
}
