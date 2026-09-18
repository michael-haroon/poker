/**
 * Scoring gear-shift detection.
 *
 * The user flags a seat when they think it has changed gears, and says which way.
 * A flag counts as a hit if a real transition in that direction happened on that
 * seat within a window of recent hands. Flags with no transition behind them are
 * false positives, because a player who cries tilt every ten hands is not reading
 * anything.
 *
 * Latency is reported in hands rather than as a pass or fail: noticing on hand 3
 * of a tilt is a different skill from noticing on hand 14.
 */

import { MODE_DIRECTION, type Mode, type ModeTransition, type ShiftAxis } from '../bots/modes'

export interface ShiftFlag {
  seatIndex: number
  hand: number
  axis: ShiftAxis
}

export interface GearShiftScore {
  /** Real transitions the user caught. */
  hits: number
  /** Real transitions that went unflagged. */
  misses: number
  /** Flags with no matching transition behind them. */
  falsePositives: number
  /** Mean hands between a transition and the flag that caught it. */
  meanLatency: number | null
  /** hits / (hits + misses). */
  recall: number
  /** hits / (hits + falsePositives). */
  precision: number
  /** hits minus half the false positives, normalised by the number of real shifts. */
  score: number
  details: {
    transition: ModeTransition
    seatIndex: number
    caughtOnHand: number | null
    latency: number | null
  }[]
}

export interface SeatTransitions {
  seatIndex: number
  transitions: readonly ModeTransition[]
}

/**
 * @param windowHands How many hands after a transition a flag still counts. A
 *   real shift takes a few hands of evidence to become visible, and stops being
 *   news after a dozen or so.
 */
export function scoreGearShifts(
  seats: readonly SeatTransitions[],
  flags: readonly ShiftFlag[],
  windowHands = 15,
): GearShiftScore {
  const details: GearShiftScore['details'] = []
  const usedFlags = new Set<ShiftFlag>()
  let hits = 0
  let misses = 0
  const latencies: number[] = []

  for (const seat of seats) {
    for (const transition of seat.transitions) {
      if (transition.to === 'steady') continue // reverting to normal is not a gear
      const axes = MODE_DIRECTION[transition.to]
      const candidate = flags
        .filter(
          (f) =>
            !usedFlags.has(f) &&
            f.seatIndex === seat.seatIndex &&
            f.hand >= transition.hand &&
            f.hand <= transition.hand + windowHands &&
            axes.includes(f.axis),
        )
        .sort((a, b) => a.hand - b.hand)[0]

      if (candidate) {
        usedFlags.add(candidate)
        hits++
        const latency = candidate.hand - transition.hand
        latencies.push(latency)
        details.push({ transition, seatIndex: seat.seatIndex, caughtOnHand: candidate.hand, latency })
      } else {
        misses++
        details.push({ transition, seatIndex: seat.seatIndex, caughtOnHand: null, latency: null })
      }
    }
  }

  const falsePositives = flags.filter((f) => !usedFlags.has(f)).length
  const realShifts = hits + misses

  return {
    hits,
    misses,
    falsePositives,
    meanLatency: latencies.length > 0 ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null,
    recall: realShifts > 0 ? hits / realShifts : 0,
    precision: hits + falsePositives > 0 ? hits / (hits + falsePositives) : 0,
    score: realShifts > 0 ? Math.max(0, (hits - 0.5 * falsePositives) / realShifts) : 0,
    details,
  }
}

/** The axes a mode change moves along, for building the UI's flag buttons. */
export const SHIFT_AXES: readonly ShiftAxis[] = ['looser', 'tighter', 'moreAggressive', 'morePassive']

export const SHIFT_AXIS_LABELS: Readonly<Record<ShiftAxis, string>> = {
  looser: 'Playing looser',
  tighter: 'Playing tighter',
  moreAggressive: 'More aggressive',
  morePassive: 'More passive',
}

/** Did this mode change actually move along this axis? */
export const modeMovesAlong = (mode: Mode, axis: ShiftAxis): boolean =>
  MODE_DIRECTION[mode].includes(axis)
