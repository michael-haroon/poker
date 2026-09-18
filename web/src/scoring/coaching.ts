/**
 * What to do differently, named as a principle rather than a number.
 *
 * Only shown in the play-known drill, where the opponent's type is already on the
 * table. In the full exercise the same text would hand over the answer the user is
 * there to work out.
 *
 * Every rule below is one of the adjustments in section 8 of
 * study/2026-09-14-session-review.md, which compresses to four lines:
 *
 *   against players who call too much, bet your good hands more often and larger
 *   against players who fold too much, bet more often with anything
 *   against players who raise too much, call more
 *   against players who never raise, believe them the one time they do
 */

import type { Archetype } from '../bots/profile'
import { MODE_LABELS, type Mode } from '../bots/modes'
import type { Action, Street } from '../engine/state/types'
import type { Grade } from './grades'

export interface Coaching {
  /** The principle, in one clause. */
  headline: string
  /** Why it applies to this opponent. */
  detail: string
}

export interface CoachingInput {
  archetype: Archetype
  mode: Mode
  grade: Grade
  villainName: string
  /** What hero did. Null when they have not acted yet. */
  chosen: Action | null
  /** What scored best. */
  best: Action
  street: Street
  /** True when the villain's last action on this street was a bet or raise. */
  villainWasAggressive: boolean
  /** Hero's equity against the range that continues, if known. */
  equity: number | null
}

const STATIONS: readonly Archetype[] = ['LP', 'MANIAC']

const isPassive = (a: Archetype): boolean => a === 'LP' || a === 'TP'
const isAggressive = (a: Archetype): boolean => a === 'MANIAC' || a === 'LAG' || a === 'TAG'
const kind = (a: Action | null): string => a?.type ?? 'none'

/**
 * The most specific applicable adjustment, or null when the play was fine and
 * there is nothing useful to add. Silence is the default: a coach who comments on
 * every hand teaches nothing.
 */
export function coachingFor(input: CoachingInput): Coaching | null {
  const { archetype, mode, grade, villainName, chosen, best, villainWasAggressive } = input
  const passive = isPassive(archetype)
  const station = STATIONS.includes(archetype)
  const chosenKind = kind(chosen)
  const bestKind = kind(best)

  // A gear change outranks the type: how they are playing right now is what you
  // are actually up against.
  if (mode === 'tilted' && grade !== 'best' && grade !== 'fine') {
    return {
      headline: `${villainName} is on tilt, so widen what you call with`,
      detail:
        'Tilt means more hands, bigger bets and almost no folding. Their range is far worse than usual, so bluff-catching that felt thin against their normal game is now comfortable.',
    }
  }
  if (mode === 'tightened' && (chosenKind === 'call' || chosenKind === 'check') && bestKind !== chosenKind) {
    return {
      headline: `${villainName} has tightened up, so give their bets more credit`,
      detail:
        'They are protecting a win: fewer hands, less bluffing, quicker to fold. Their bets mean more than they did an hour ago, and your bluffs get through more often.',
    }
  }

  // Leaving value on the table against someone who cannot fold.
  if (station && (chosenKind === 'check' || chosenKind === 'call') && (bestKind === 'bet' || bestKind === 'raise')) {
    return {
      headline: `Bet. ${villainName} calls too much for a check to be right`,
      detail:
        'If you beat more than half of what calls you, betting is better than checking, whatever the pot size and however often they fold. Three streets of value against a caller is where the money is.',
    }
  }

  // Bluffing into someone who never folds. When you are first to act the better
  // play is usually checking rather than folding, so both count. The equity guard
  // keeps this from firing on a strong hand that simply wanted a different line.
  if (
    station &&
    (chosenKind === 'bet' || chosenKind === 'raise') &&
    (bestKind === 'fold' || bestKind === 'check') &&
    (input.equity === null || input.equity < 0.5)
  ) {
    return {
      headline: `Do not bluff ${villainName}`,
      detail:
        'They do not fold, so a bluff is a donation rather than a play. Save the aggression for hands that want to be called.',
    }
  }

  // Paying off the one time the rock wakes up.
  if (passive && villainWasAggressive && chosenKind === 'call' && bestKind === 'fold') {
    return {
      headline: `Believe ${villainName}. Passive players do not bluff-raise`,
      detail:
        'Rare aggression from someone who checks and calls all night is the most reliable signal at the table. When they raise, they have it, and folding is the whole read.',
    }
  }

  // Over-folding to a player whose range is garbage.
  if (archetype === 'MANIAC' && chosenKind === 'fold' && bestKind !== 'fold') {
    return {
      headline: `Call ${villainName} down lighter than feels comfortable`,
      detail:
        'Their raising range is trash and yours does not have to be. Folding here converts a large edge into a leak, which is exactly backwards: aggressive loose players are where the money is.',
    }
  }

  // The one type to fold more against.
  if ((archetype === 'LAG' || archetype === 'TAG') && chosenKind === 'call' && bestKind === 'fold') {
    return {
      headline: `Fold more against ${villainName}`,
      detail:
        'Aggression with structure is the one type worth folding to. They size purposefully and they do not fire without a reason, so bluff-catching light against them is where a good player loses money.',
    }
  }

  // Sizing too small against someone who ignores the price.
  if (
    station &&
    (chosenKind === 'bet' || chosenKind === 'raise') &&
    (bestKind === 'bet' || bestKind === 'raise') &&
    chosen?.to !== undefined &&
    best.to !== undefined &&
    best.to > chosen.to * 1.4
  ) {
    return {
      headline: `Bet bigger against ${villainName}`,
      detail:
        'Their calling threshold barely responds to price, so the extra money is not buying fold equity, it is building a pot while you hold the equity advantage. When price is nearly free, take more of it.',
    }
  }

  // Missing a cheap bluff against someone who folds a lot.
  if (
    !station &&
    isAggressive(archetype) === false &&
    chosenKind === 'check' &&
    (bestKind === 'bet' || bestKind === 'raise')
  ) {
    return {
      headline: `Bet at ${villainName} more often`,
      detail:
        'They fold to aggression and surrender a lot of small pots. The money against a rock comes from the pots they give up, not from the one they finally wake up in.',
    }
  }

  return null
}

/** Short label for a revealed gear, for the seat plate. */
export const gearLabel = (mode: Mode): string | null =>
  mode === 'steady' ? null : MODE_LABELS[mode]
