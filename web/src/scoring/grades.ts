/**
 * Grading a decision by how much expected value it gave up, in big blinds.
 *
 * Big blinds rather than dollars because the thresholds should mean the same
 * thing at $1/$2 and $2/$5, and because bb/100 is the unit the user already
 * thinks in from their session review.
 */

export type Grade = 'best' | 'fine' | 'inaccuracy' | 'mistake' | 'blunder'

export const GRADES: readonly Grade[] = ['best', 'fine', 'inaccuracy', 'mistake', 'blunder']

/** Upper bound of EV loss in big blinds for each grade. */
export const GRADE_THRESHOLDS: Readonly<Record<Grade, number>> = {
  best: 0.1,
  fine: 0.5,
  inaccuracy: 1.5,
  mistake: 4,
  blunder: Infinity,
}

export const GRADE_LABELS: Readonly<Record<Grade, string>> = {
  best: 'Best',
  fine: 'Fine',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
}

export function gradeFor(evLossBb: number): Grade {
  const loss = Math.max(0, evLossBb)
  if (loss <= GRADE_THRESHOLDS.best) return 'best'
  if (loss <= GRADE_THRESHOLDS.fine) return 'fine'
  if (loss <= GRADE_THRESHOLDS.inaccuracy) return 'inaccuracy'
  if (loss <= GRADE_THRESHOLDS.mistake) return 'mistake'
  return 'blunder'
}

/** Weight used when aggregating grades into a session score, 1 = perfect. */
export const GRADE_SCORE: Readonly<Record<Grade, number>> = {
  best: 1,
  fine: 0.85,
  inaccuracy: 0.6,
  mistake: 0.3,
  blunder: 0,
}
