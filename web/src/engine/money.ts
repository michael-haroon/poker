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

export const formatDollars = (n: number): string =>
  n < 0 ? `-$${Math.abs(Math.round(n)).toLocaleString()}` : `$${Math.round(n).toLocaleString()}`

/** Exact dollars including cents, for EV figures where rounding would mislead. */
export const formatDollarsPrecise = (n: number): string => {
  const abs = Math.abs(n)
  const s = abs < 10 ? abs.toFixed(2) : abs.toFixed(abs < 100 ? 1 : 0)
  return (n < 0 ? '-$' : '$') + s
}

export const toBb = (amount: number, bb: number): number => amount / bb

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

/**
 * Equity you need to call profitably.
 *
 * `pot` is the total pot INCLUDING the bet you are facing, which is what
 * HandState.pot always holds. Getting that convention wrong is an easy and
 * expensive mistake: with $19 in the middle and $16 to call, the answer is 46%,
 * and treating the $19 as if it excluded the bet gives 31%.
 *
 *   required = toCall / (pot + toCall)
 *
 * This is the same quantity as the textbook `B / (P + 2B)` where P excludes the
 * bet, since pot = P + B.
 */
export function requiredEquity(pot: number, toCall: number): number {
  if (toCall <= 0) return 0
  return toCall / (pot + toCall)
}

/**
 * The price as odds to one: 3 means you are getting 3 to 1. `pot` includes the
 * bet you are facing, so this is simply what you stand to win over what it costs.
 */
export function potOdds(pot: number, toCall: number): number {
  if (toCall <= 0) return Infinity
  return pot / toCall
}

/** Chip denomination in play at a given size. */
function chipStep(amount: number): number {
  if (amount < 20) return 1
  if (amount < 100) return 5
  if (amount < 500) return 10
  return 25
}

/**
 * Round up to the next chip. Isolation raises round up rather than to nearest,
 * both because that is the playbook's wording and because the extra money is
 * free against someone whose calling threshold barely responds to price.
 */
export function roundUpToChips(amount: number): number {
  const step = chipStep(amount)
  return Math.ceil(amount / step) * step
}

/**
 * Standard live isolation sizing: about 5bb plus 2bb per limper, rounded up. At
 * $1/$2 that is $14 against one limper and $25 against three, which matches the
 * bands the session review recommends.
 */
export function isolationSize(bb: number, limpers: number): number {
  return roundUpToChips(bb * (5 + 2 * limpers))
}
