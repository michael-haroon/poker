/**
 * Dollar amounts, live chip denominations, bet sizing presets and pot odds.
 *
 * Everything in the engine is integer dollars. Live games do not deal in
 * fractional bets, and integer money means chip conservation can be asserted
 * exactly rather than within a tolerance.
 */

export interface Stakes {
  sb: number
  bb: number
  /** Optional mandatory straddle from the first seat to act. */
  straddle?: number
}

export const STAKES_1_2: Stakes = { sb: 1, bb: 2 }
export const STAKES_1_3: Stakes = { sb: 1, bb: 3 }
export const STAKES_2_5: Stakes = { sb: 2, bb: 5 }

export const formatDollars = (n: number): string =>
  n < 0 ? `-$${Math.abs(Math.round(n)).toLocaleString()}` : `$${Math.round(n).toLocaleString()}`

/** Exact dollars including cents, for EV figures where rounding would mislead. */
export const formatDollarsPrecise = (n: number): string => {
  const abs = Math.abs(n)
  const s = abs < 10 ? abs.toFixed(2) : abs.toFixed(abs < 100 ? 1 : 0)
  return (n < 0 ? '-$' : '$') + s
}

export const toBb = (amount: number, bb: number): number => amount / bb
export const formatBb = (amount: number, bb: number): string => `${(amount / bb).toFixed(1)}bb`

/**
 * Live players bet round numbers. Rounding bot sizings to plausible chip
 * amounts is a small thing that matters a lot for realism: a bot that bets $37
 * reads as a solver, one that bets $35 reads as a person.
 */
export function roundToChips(amount: number): number {
  const a = Math.round(amount)
  if (a < 20) return a
  if (a < 100) return Math.round(a / 5) * 5
  if (a < 500) return Math.round(a / 10) * 10
  return Math.round(a / 25) * 25
}

export type SizePreset = '1/4' | '1/3' | '1/2' | '2/3' | '3/4' | 'pot' | 'allin'

export const SIZE_PRESET_FRACTIONS: Readonly<Record<Exclude<SizePreset, 'allin'>, number>> = {
  '1/4': 0.25,
  '1/3': 1 / 3,
  '1/2': 0.5,
  '2/3': 2 / 3,
  '3/4': 0.75,
  pot: 1,
}

/**
 * The total-committed target for a preset.
 *
 * "Half pot" means a bet of half the pot *after* calling the outstanding bet,
 * which is the convention every poker interface uses:
 *   raiseTo = facing + call + fraction x (pot + facing + call)
 */
export function presetTo(
  preset: SizePreset,
  opts: {
    /** Total pot before this action, including all bets already out this street. */
    pot: number
    /** Highest total committed this street by anyone. */
    currentBet: number
    /** Hero's own committed amount this street. */
    committed: number
    /** Hero's remaining stack. */
    stack: number
  },
): number {
  const { pot, currentBet, committed, stack } = opts
  const maxTo = committed + stack
  if (preset === 'allin') return maxTo
  const toCall = currentBet - committed
  const potAfterCall = pot + toCall
  const raiseBy = SIZE_PRESET_FRACTIONS[preset] * potAfterCall
  return Math.min(maxTo, roundToChips(currentBet + raiseBy))
}

/** Equity needed to call: bet / (pot + 2 x bet). */
export function requiredEquity(pot: number, bet: number): number {
  if (bet <= 0) return 0
  return bet / (pot + 2 * bet)
}

/** Price expressed as odds against, e.g. 3 means 3:1. */
export function potOdds(pot: number, bet: number): number {
  if (bet <= 0) return Infinity
  return (pot + bet) / bet
}

/** Rule of two and four: rough equity from a count of outs. */
export function outsEquity(outs: number, cardsToCome: 1 | 2): number {
  return cardsToCome === 1 ? Math.min(1, outs * 0.02) : Math.min(1, outs * 0.04)
}

/** Standard live isolation sizing: about 5bb plus 2bb per limper. */
export function isolationSize(bb: number, limpers: number): number {
  return roundToChips(bb * (5 + 2 * limpers))
}
