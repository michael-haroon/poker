/**
 * Player-type profiles.
 *
 * A profile is a set of frequencies, not a strategy. Bot decisions are
 * probability distributions over actions derived from these numbers, which is
 * what makes a bot's true range at any node exact Bayesian bookkeeping rather
 * than a guess: multiply each combo's weight by P(observed action | combo).
 *
 * The parameter names are the ones a live player actually tracks by eye, because
 * the point of the app is to train reading them: how often they enter a pot, how
 * often they raise instead of limping, whether they fold to a bet, whether they
 * ever bluff.
 */

import type { Bucket } from '../engine/board'
import type { PosGroup } from '../engine/positions'
import type { HandBias } from '../engine/ranking'

export type Archetype = 'LP' | 'MANIAC' | 'LAG' | 'TP' | 'TAG'

export const ARCHETYPES: readonly Archetype[] = ['LP', 'MANIAC', 'LAG', 'TP', 'TAG']

export const ARCHETYPE_LABELS: Readonly<Record<Archetype, string>> = {
  LP: 'Loose-Passive',
  MANIAC: 'Maniac',
  LAG: 'Loose-Aggressive',
  TP: 'Tight-Passive',
  TAG: 'Tight-Aggressive',
}

export const ARCHETYPE_SHORT: Readonly<Record<Archetype, string>> = {
  LP: 'LP',
  MANIAC: 'MAN',
  LAG: 'LAG',
  TP: 'TP',
  TAG: 'TAG',
}

export const ARCHETYPE_BLURB: Readonly<Record<Archetype, string>> = {
  LP: 'The station. Limps constantly, calls raises, calls down, almost never raises. Your income.',
  MANIAC: 'Loose and aggressive with no structure. Raises everything, folds nothing. High variance, high edge.',
  LAG: 'Aggression with structure. Folds to 3-bets, sizes purposefully. The one type you should fold more against.',
  TP: 'The rock. Few hands, checks and calls, folds to aggression. When they raise, believe them.',
  TAG: 'The reg. Few hands but raises when involved, consistent sizings, does not pay off.',
}

export type StreetPF = 'flop' | 'turn' | 'river'
export const POSTFLOP_STREETS: readonly StreetPF[] = ['flop', 'turn', 'river']

/**
 * A distribution over bet sizes. Postflop sizes are pot fractions; preflop sizes
 * are big-blind multiples. Overlapping options across hand strengths is the
 * point: a size distribution that is deterministic per bucket turns bet sizing
 * into a decoder ring, and real players are not that clean.
 */
export interface SizeDist {
  kind: 'pot-fraction' | 'bb'
  options: readonly { v: number; p: number }[]
}

export interface PreflopParams {
  /** P(voluntarily putting money in) by position group, in an unopened pot. */
  vpip: Record<PosGroup, number>
  /** Of the hands entered, the share that comes in raising. Absolute, not conditional. */
  pfr: Record<PosGroup, number>
  /** Extra willingness to overlimp when there are limpers ahead, 0..1. */
  limpBehind: number
  /** P(raising rather than limping when limpers are already in). */
  isoRaise: number
  /** Range width, as a fraction of all hands, that continues against one raise. */
  coldCall: number
  /** Range width that 3-bets. */
  threeBet: number
  /** Share of the 3-betting range that is a bluff rather than value. */
  threeBetBluff: number
  /** P(folding) when facing a 3-bet with a hand outside the continue range. */
  foldTo3Bet: number
  /** Range width that calls a 3-bet. */
  callTo3Bet: number
  /** Range width that 4-bets. */
  fourBet: number
  /** Extra 3-betting when there is a caller between the raiser and this seat. */
  squeeze: number
  /** 0 = ignores the price entirely (station), 1 = fully price aware. */
  priceSensitivity: number
  /** 0 = plays the same range from every seat (maniac), 1 = full positional curve. */
  positionalAwareness: number
  openSize: SizeDist
  isoSize: SizeDist
  threeBetSize: SizeDist
  /** Which kinds of hands this player likes, beyond raw equity. */
  handBias: HandBias
  /** Width of the logistic band around range boundaries. Larger = fuzzier range. */
  edgeSoftness: number
}

export interface PostflopStreetParams {
  /** P(betting) as the preflop or previous-street aggressor. */
  cbet: number
  /** Multiplier on cbet when continuing after having bet the previous street. */
  barrel: number
  /** P(betting into the previous street's aggressor when out of position). */
  donk: number
  /** Base P(raising) when facing a bet, before the per-bucket weighting. */
  raiseVsBet: number
  /** P(check-raising) as a multiplier on raiseVsBet when out of position. */
  checkRaise: number
  /** P(folding) by hand bucket, facing a half-pot bet. */
  foldToBet: Record<Bucket, number>
  /** How much fold frequency responds to bet size. 0 = a station, price blind. */
  betSizeSensitivity: number
  /** P(betting) by bucket when checked to or first to act without being the aggressor. */
  betWhenCheckedTo: Record<Bucket, number>
  betSize: SizeDist
  raiseSize: SizeDist
  /** Multiplier on betting frequency with air. 0 = never bluffs. */
  bluffFreq: number
  /** P(checking) a very strong hand rather than betting it. */
  slowplay: number
  /**
   * Station-ness. Scales fold frequencies down for any made pair or draw,
   * which is the single most exploitable trait in a live game.
   */
  callDownFactor: number
  /** How strongly bet size correlates with hand strength. 0 = no sizing tell. */
  sizeTell: number
  /** Multiplier on raising with air and draws. Unset = same as bluffFreq. */
  raiseBluffFreq?: number
  /**
   * P(betting a weak hand) when every player before them on this street checked.
   * Unset or 0 = no extra stabbing beyond betWhenCheckedTo.
   */
  stabWhenCheckedAround?: number
}

export interface GearParams {
  /** How readily a lost pot pushes this player into a looser, wilder mode. */
  tiltProneness: number
  /** How readily a big win pushes this player into protecting the stack. */
  tightenProneness: number
  /** P(drifting mode) per hand, absent any trigger. */
  driftRate: number
  /** Minimum hands a mode lasts before it can revert. */
  minDwellHands: number
}

export interface Profile {
  id: string
  name: string
  archetype: Archetype
  preflop: PreflopParams
  postflop: Record<StreetPF, PostflopStreetParams>
  showdown: {
    /** Went to showdown, as a fraction of hands played. Display and stats only. */
    wtsd: number
    /** Whether this player tables a losing bluff instead of mucking it. */
    showsBluffs: boolean
  }
  gears: GearParams
  /** Buy-in in big blinds, and the level below which they top back up. */
  buyInBb: number
  topUpBelowBb: number | null
  /** Set when the profile was derived from a real player in the notebook. */
  realPlayerId?: string
  /** Named tells layered on the archetype, by trait id. See traits.ts. */
  traits?: readonly string[]
  avatarSeed: number
}

export const BUCKET_ORDER: readonly Bucket[] = [
  'air',
  'weakDraw',
  'strongDraw',
  'weakPair',
  'midPair',
  'topPair',
  'overpair',
  'twoPairPlus',
  'nuts',
]

/** How strong a bucket is, 0..1. Drives sizing tells and raise weighting. */
export const BUCKET_STRENGTH: Readonly<Record<Bucket, number>> = {
  air: 0.05,
  weakDraw: 0.2,
  strongDraw: 0.35,
  weakPair: 0.35,
  midPair: 0.5,
  topPair: 0.68,
  overpair: 0.8,
  twoPairPlus: 0.9,
  nuts: 1,
}

export const bucketRecord = (values: Record<Bucket, number>): Record<Bucket, number> => ({ ...values })

/** Uniform record helper for building parameter tables. */
export function fillBuckets(value: number): Record<Bucket, number> {
  return {
    air: value,
    weakDraw: value,
    strongDraw: value,
    weakPair: value,
    midPair: value,
    topPair: value,
    overpair: value,
    twoPairPlus: value,
    nuts: value,
  }
}

export function fillPositions(value: number): Record<PosGroup, number> {
  return { EP: value, MP: value, LP: value, SB: value, BB: value }
}

/** Deep copy, so jitter and mode adjustments never alias a shared preset. */
export function cloneProfile(p: Profile): Profile {
  return {
    ...p,
    preflop: {
      ...p.preflop,
      vpip: { ...p.preflop.vpip },
      pfr: { ...p.preflop.pfr },
      handBias: { ...p.preflop.handBias },
      openSize: { kind: p.preflop.openSize.kind, options: p.preflop.openSize.options.map((o) => ({ ...o })) },
      isoSize: { kind: p.preflop.isoSize.kind, options: p.preflop.isoSize.options.map((o) => ({ ...o })) },
      threeBetSize: {
        kind: p.preflop.threeBetSize.kind,
        options: p.preflop.threeBetSize.options.map((o) => ({ ...o })),
      },
    },
    postflop: {
      flop: cloneStreet(p.postflop.flop),
      turn: cloneStreet(p.postflop.turn),
      river: cloneStreet(p.postflop.river),
    },
    showdown: { ...p.showdown },
    gears: { ...p.gears },
    ...(p.traits ? { traits: [...p.traits] } : {}),
  }
}

function cloneStreet(s: PostflopStreetParams): PostflopStreetParams {
  return {
    ...s,
    foldToBet: { ...s.foldToBet },
    betWhenCheckedTo: { ...s.betWhenCheckedTo },
    betSize: { kind: s.betSize.kind, options: s.betSize.options.map((o) => ({ ...o })) },
    raiseSize: { kind: s.raiseSize.kind, options: s.raiseSize.options.map((o) => ({ ...o })) },
  }
}

/**
 * Aggregate statistics a player would read off a profile at the table. Used by
 * the notebook preview and by the sim's verification report.
 */
export interface ProfileSummary {
  vpip: number
  pfr: number
  threeBet: number
  aggression: number
  foldToCbet: number
}

export function summariseProfile(p: Profile): ProfileSummary {
  const groups: PosGroup[] = ['EP', 'MP', 'LP', 'SB', 'BB']
  // Weight by how many seats fall in each group at a 9-handed table.
  const weights: Record<PosGroup, number> = { EP: 3, MP: 2, LP: 2, SB: 1, BB: 1 }
  let vpip = 0
  let pfr = 0
  let total = 0
  for (const g of groups) {
    vpip += p.preflop.vpip[g] * weights[g]
    pfr += p.preflop.pfr[g] * weights[g]
    total += weights[g]
  }
  const f = p.postflop.flop
  const aggressionNumer = f.cbet + f.raiseVsBet + f.betWhenCheckedTo.topPair
  const aggressionDenom = f.foldToBet.midPair + 0.5
  return {
    vpip: vpip / total,
    pfr: pfr / total,
    threeBet: p.preflop.threeBet,
    aggression: aggressionNumer / aggressionDenom,
    foldToCbet: (f.foldToBet.air + f.foldToBet.weakDraw + f.foldToBet.weakPair) / 3,
  }
}
