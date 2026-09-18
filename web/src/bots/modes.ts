/**
 * Gear shifting.
 *
 * The whole premise of the app is that real opponents are not a fixed strategy:
 * they tighten up after winning a big pot, they go on tilt after losing one, and
 * a station who has been card dead for an hour starts limping even wider. A
 * trainer whose bots have static frequencies teaches you to read a constant.
 *
 * Each bot carries a hidden mode which multiplies its parameters. Modes follow a
 * Markov chain updated once per hand, with transition probabilities driven by
 * what actually happened to that player. The mode log is the ground truth the
 * gear-shift detection score is measured against.
 */

import type { Rng } from '../engine/rng'
import type { GearParams, Profile } from './profile'

export type Mode = 'steady' | 'tilted' | 'tightened' | 'loosePassiveDrift'

export const MODES: readonly Mode[] = ['steady', 'tilted', 'tightened', 'loosePassiveDrift']

export const MODE_LABELS: Readonly<Record<Mode, string>> = {
  steady: 'Steady',
  tilted: 'Tilted',
  tightened: 'Tightened up',
  loosePassiveDrift: 'Drifting loose-passive',
}

/** Which direction a shift moved, for scoring the user's detection. */
export type ShiftAxis = 'looser' | 'tighter' | 'moreAggressive' | 'morePassive'

export const MODE_DIRECTION: Readonly<Record<Mode, readonly ShiftAxis[]>> = {
  steady: [],
  tilted: ['looser', 'moreAggressive'],
  tightened: ['tighter'],
  loosePassiveDrift: ['looser', 'morePassive'],
}

export interface ModeMultipliers {
  vpip: number
  pfr: number
  /** Scales betting and raising frequencies. */
  aggression: number
  /** Scales fold frequencies. Below 1 means calling more. */
  foldToBet: number
  bluff: number
  sizing: number
  /** Scales 3-bet and 4-bet frequencies. */
  reraise: number
}

const NEUTRAL: ModeMultipliers = {
  vpip: 1,
  pfr: 1,
  aggression: 1,
  foldToBet: 1,
  bluff: 1,
  sizing: 1,
  reraise: 1,
}

export const MODE_MULTIPLIERS: Readonly<Record<Mode, ModeMultipliers>> = {
  steady: NEUTRAL,
  // Playing too many hands, too fast, too big, and refusing to fold.
  tilted: { vpip: 1.35, pfr: 1.4, aggression: 1.5, foldToBet: 0.6, bluff: 1.8, sizing: 1.3, reraise: 1.6 },
  // Protecting a win: fewer hands, less bluffing, quicker to fold.
  tightened: { vpip: 0.7, pfr: 0.8, aggression: 0.8, foldToBet: 1.2, bluff: 0.6, sizing: 0.9, reraise: 0.7 },
  // Bored or card dead: playing more hands but not betting them.
  loosePassiveDrift: { vpip: 1.3, pfr: 0.75, aggression: 0.75, foldToBet: 0.85, bluff: 0.7, sizing: 0.9, reraise: 0.6 },
}

export interface ModeState {
  mode: Mode
  /** Hand number at which the current mode began. */
  sinceHand: number
}

export interface ModeTransition {
  hand: number
  from: Mode
  to: Mode
  trigger: string
}

/** What happened to this player in the hand just finished. */
export interface HandOutcome {
  /** Net chips won or lost, in big blinds. */
  netBb: number
  /** Went to showdown. */
  showdown: boolean
  /** Lost at showdown while holding the better hand going in. */
  lostAsFavourite: boolean
  /** Stack after the hand, in big blinds. */
  stackBb: number
  /** Stack before the hand, in big blinds. */
  startStackBb: number
}

export type GearFrequency = 'off' | 'rare' | 'normal' | 'frequent'

export const GEAR_FREQUENCY_MULT: Readonly<Record<GearFrequency, number>> = {
  off: 0,
  rare: 0.4,
  normal: 1,
  frequent: 2.2,
}

export const initialModeState = (): ModeState => ({ mode: 'steady', sinceHand: 0 })

/**
 * Advance a bot's mode one hand. Returns the new state and, when the mode
 * changed, the transition record used as ground truth for scoring.
 */
export function stepMode(
  state: ModeState,
  gears: GearParams,
  outcome: HandOutcome,
  handNumber: number,
  rng: Rng,
  frequency: GearFrequency = 'normal',
): { state: ModeState; transition: ModeTransition | null } {
  const scale = GEAR_FREQUENCY_MULT[frequency]
  if (scale === 0) return { state, transition: null }

  const dwell = handNumber - state.sinceHand
  if (dwell < gears.minDwellHands) return { state, transition: null }

  const change = (to: Mode, trigger: string) => ({
    state: { mode: to, sinceHand: handNumber },
    transition: { hand: handNumber, from: state.mode, to, trigger },
  })

  if (state.mode !== 'steady') {
    // Modes decay back to steady. Tilt burns out faster than a tightened mood.
    const recovery = (state.mode === 'tilted' ? 0.12 : 0.08) * (1 / Math.max(0.4, scale))
    if (rng.next() < recovery) return change('steady', 'mode ran its course')
    return { state, transition: null }
  }

  // Triggers, evaluated from the strongest signal down.
  let tilt = gears.driftRate * 0.5
  let trigger = 'drift'
  if (outcome.lostAsFavourite) {
    tilt += gears.tiltProneness * 0.32
    trigger = 'lost a big pot as the favourite'
  } else if (outcome.netBb < -40) {
    tilt += gears.tiltProneness * 0.28
    trigger = 'lost a big pot'
  } else if (outcome.netBb < -15) {
    tilt += gears.tiltProneness * 0.1
    trigger = 'lost a medium pot'
  }
  tilt *= scale
  if (rng.next() < tilt) return change('tilted', trigger)

  let tighten = gears.driftRate * 0.5
  let tightenTrigger = 'drift'
  if (outcome.netBb > 60 || outcome.stackBb > outcome.startStackBb * 1.9) {
    tighten += gears.tightenProneness * 0.26
    tightenTrigger = 'protecting a big win'
  } else if (outcome.netBb > 25) {
    tighten += gears.tightenProneness * 0.1
    tightenTrigger = 'up in the session'
  }
  tighten *= scale
  if (rng.next() < tighten) return change('tightened', tightenTrigger)

  const drift = gears.driftRate * scale
  if (rng.next() < drift) return change('loosePassiveDrift', 'card dead, getting bored')

  return { state, transition: null }
}

/** The multipliers currently in force for a bot. */
export const multipliersFor = (mode: Mode): ModeMultipliers => MODE_MULTIPLIERS[mode]

/**
 * Human readable description of what a mode does, for the review screen's mode
 * timeline. Naming the change is what turns "I felt they sped up" into a read.
 */
export function describeMode(mode: Mode, profile: Profile): string {
  switch (mode) {
    case 'steady':
      return `${profile.name} is playing their normal game`
    case 'tilted':
      return `${profile.name} is tilted: more hands, bigger bets, will not fold`
    case 'tightened':
      return `${profile.name} has tightened up to protect a win`
    case 'loosePassiveDrift':
      return `${profile.name} is drifting: playing more hands but not betting them`
  }
}
