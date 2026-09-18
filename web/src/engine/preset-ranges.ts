/**
 * Reference ranges, ported verbatim from scripts/session_review_equities.py so
 * the web app and the Python research agree on what "a station's range" means.
 *
 * These are constructions, not measurements: they are one person's model of live
 * $1/$2 opponents. Every equity number in study/2026-09-14-session-review.md is
 * conditional on them, which is exactly why they live in one named place where
 * they can be edited and re-validated.
 */

export const PAIRS = [
  '22', '33', '44', '55', '66', '77', '88', '99', 'TT', 'JJ', 'QQ', 'KK', 'AA',
] as const

export const AX_S = [
  'A2s', 'A3s', 'A4s', 'A5s', 'A6s', 'A7s', 'A8s', 'A9s', 'ATs', 'AJs', 'AQs', 'AKs',
] as const

export const AX_O = [
  'A2o', 'A3o', 'A4o', 'A5o', 'A6o', 'A7o', 'A8o', 'A9o', 'ATo', 'AJo', 'AQo', 'AKo',
] as const

export const KX_S = [
  'K2s', 'K3s', 'K4s', 'K5s', 'K6s', 'K7s', 'K8s', 'K9s', 'KTs', 'KJs', 'KQs',
] as const

export const KX_O = ['K9o', 'KTo', 'KJo', 'KQo'] as const
export const QX_S = ['Q6s', 'Q7s', 'Q8s', 'Q9s', 'QTs', 'QJs'] as const
export const QX_O = ['QTo', 'QJo'] as const
export const JX_S = ['J7s', 'J8s', 'J9s', 'JTs'] as const

/** Suited connectors, 32s through T9s. */
export const SC = ['32s', '43s', '54s', '65s', '76s', '87s', '98s', 'T9s'] as const

/** Suited one-gappers. */
export const SG = ['53s', '64s', '75s', '86s', '97s', 'T8s', 'J9s'] as const

export const BROADWAY_O = [
  'JTo', 'QJo', 'KJo', 'KQo', 'ATo', 'AJo', 'AQo', 'AKo', 'KTo', 'QTo',
] as const

const uniq = (xs: readonly string[]): string[] => [...new Set(xs)].sort()

/**
 * A loose-aggressive live player's stack-off range: roughly the top 40% of
 * hands. Wide, but not literally any two cards.
 */
export const LAG_WIDE: readonly string[] = uniq([
  ...PAIRS, ...AX_S, ...AX_O, ...KX_S, ...KX_O, ...QX_S, ...QX_O, ...JX_S, ...SC, ...SG,
])

/**
 * A loose-passive station's range for calling a raise: wider still, dropping
 * only genuine offsuit trash. Roughly 55% of hands.
 */
export const STATION_CALL: readonly string[] = uniq([
  ...LAG_WIDE,
  'Q2s', 'Q3s', 'Q4s', 'Q5s',
  'J2s', 'J3s', 'J4s', 'J5s', 'J6s',
  'T2s', 'T3s', 'T4s', 'T5s', 'T6s', 'T7s',
  '94s', '95s', '96s',
  'T8o', 'J8o', 'J9o', 'Q8o', 'Q9o', 'K8o',
  '98o', '87o', '76o', '65o',
])

/** A tight player's range for putting in a lot of money. */
export const TIGHT_STACKOFF: readonly string[] = ['JJ', 'QQ', 'KK', 'AA', 'AKs', 'AKo', 'AQs']

/** A tight-passive player's early-position limp/open range. */
export const TP_EARLY: readonly string[] = uniq([
  ...PAIRS,
  'AKs', 'AQs', 'AJs', 'ATs', 'KQs', 'KJs', 'QJs', 'JTs',
  'AKo', 'AQo', 'AJo', 'KQo', 'ATo', 'KJo', 'QJo',
])

/** The range a tight-passive player raises with: believe them. */
export const TP_RAISE: readonly string[] = ['JJ', 'QQ', 'KK', 'AA', 'AKs', 'AKo', 'AQs', 'AQo']

/**
 * Conventional live opening ranges by position, from section 5 of the session
 * review. Flagged there as conventional recommendations rather than solver
 * output, and used here as the UI's grid presets and as sanity targets for the
 * tight-aggressive bot's range width.
 */
export const POSITION_OPENS: Readonly<Record<string, { percent: number; spec: string }>> = {
  UTG: { percent: 11, spec: '77+, AJs+, KQs, AQo+' },
  LJ: { percent: 16, spec: '55+, ATs+, KTs+, QJs, JTs, AJo+, KQo' },
  HJ: { percent: 18, spec: '55+, ATs+, KTs+, QTs, QJs, JTs, AJo+, KQo' },
  CO: { percent: 25, spec: '22+, A2s+, K9s+, QTs+, JTs, T9s, 98s, ATo+, KJo+' },
  BTN: {
    percent: 40,
    spec: '22+, A2s+, K7s+, Q8s+, J8s+, T8s+, 98s, 87s, 76s, 65s, A8o+, KTo+, QTo+, JTo',
  },
  SB: { percent: 20, spec: '22+, A2s+, KTs+, QTs+, JTs, T9s, ATo+, KJo+' },
}

/**
 * The wide isolation range the review recommends from late position against one
 * limping fish: roughly the top 25-30% of hands.
 */
export const ISO_LATE: readonly string[] = uniq([
  ...PAIRS, ...AX_S,
  'ATo', 'AJo', 'AQo', 'AKo',
  'KJo', 'KQo',
  'KTs', 'KJs', 'KQs',
  'QTs', 'QJs', 'JTs',
  '76s', '87s', '98s', 'T9s',
])
