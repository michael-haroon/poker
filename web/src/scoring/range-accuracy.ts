/**
 * Scoring a range read.
 *
 * The metric is combo weighted, because that is how ranges actually work: being
 * wrong about pocket kings costs six combinations and being wrong about ace-king
 * offsuit costs twelve. A class-counting metric would tell the user their read was
 * fine when they had missed a quarter of the villain's hands.
 *
 * Alongside the score, the report says what kind of wrong the read was. "F1 0.71"
 * teaches nothing; "you were 40 combos too tight and you are missing the small
 * pairs" is the feedback that changes the next read.
 */

import { CLASS_INFO, COMBOS_OF_CLASS, NUM_CLASSES, NUM_COMBOS, type ClassIndex } from '../engine/hand-classes'
import {
  availableComboCount,
  comboCount,
  expandToCombos,
  normaliseToMax,
  type Blockers,
  type ComboWeights,
  type RangeWeights,
} from '../engine/range'
import { equityVsRange } from '../engine/equity'
import type { Card } from '../engine/cards'

export interface RangeAccuracy {
  /** Soft F1 over combo weights, 0..1. */
  f1: number
  precision: number
  recall: number
  /** Combos the user included that are really there. */
  truePositive: number
  /** Combos the user included that are not there. */
  falsePositive: number
  /** Combos the user missed. */
  falseNegative: number
  userCombos: number
  trueCombos: number
  /** Positive when the user's range is too wide. */
  widthErrorCombos: number
  /** What kind of wrong the read was, in words. */
  direction: string
  /** The biggest specific misses, worst first. */
  missedGroups: string[]
  overIncludedGroups: string[]
  /**
   * Hero equity against the user's believed range minus equity against the true
   * range, in percentage points. This is what the misread would actually cost.
   */
  equityErrorPoints: number | null
}

/**
 * @param userRange  what the user painted on the grid
 * @param trueRange  the tracker's combo weights (unnormalised is fine)
 * @param blockers   hero's cards plus the board
 */
export function scoreRange(
  userRange: RangeWeights,
  trueRange: ComboWeights,
  blockers: Blockers,
  opts: { heroCards?: readonly [Card, Card]; board?: readonly Card[] } = {},
): RangeAccuracy {
  const user = expandToCombos(userRange, blockers)
  const truth = normaliseToMax(trueRange)

  let tp = 0
  let fp = 0
  let fn = 0
  for (let ci = 0; ci < NUM_COMBOS; ci++) {
    const u = user[ci]!
    const t = truth[ci]!
    tp += Math.min(u, t)
    if (u > t) fp += u - t
    else if (t > u) fn += t - u
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0
  const f1 = 2 * tp + fp + fn > 0 ? (2 * tp) / (2 * tp + fp + fn) : 1

  const userCombos = comboCount(user)
  const trueCombos = comboCount(truth)
  const widthError = userCombos - trueCombos

  // Per-class surplus and deficit, to name the specific misses.
  const missed: { name: string; combos: number }[] = []
  const over: { name: string; combos: number }[] = []
  for (let cls = 0; cls < NUM_CLASSES; cls++) {
    let u = 0
    let t = 0
    for (const ci of COMBOS_OF_CLASS[cls]!) {
      u += user[ci]!
      t += truth[ci]!
    }
    const name = CLASS_INFO[cls]!.name
    if (t - u > 0.5) missed.push({ name, combos: t - u })
    else if (u - t > 0.5) over.push({ name, combos: u - t })
  }
  missed.sort((a, b) => b.combos - a.combos)
  over.sort((a, b) => b.combos - a.combos)

  const available = availableComboCount(blockers)
  const direction = describeDirection(widthError, trueCombos, available, f1)

  let equityErrorPoints: number | null = null
  if (opts.heroCards && comboCount(user) > 0 && trueCombos > 0) {
    const board = opts.board ?? []
    const believed = equityVsRange(opts.heroCards, user, board, { trials: 12_000, fast: true, seed: 5 }).equity
    const actual = equityVsRange(opts.heroCards, truth, board, { trials: 12_000, fast: true, seed: 5 }).equity
    equityErrorPoints = (believed - actual) * 100
  }

  return {
    f1,
    precision,
    recall,
    truePositive: tp,
    falsePositive: fp,
    falseNegative: fn,
    userCombos,
    trueCombos,
    widthErrorCombos: widthError,
    direction,
    missedGroups: summariseGroups(missed),
    overIncludedGroups: summariseGroups(over),
    equityErrorPoints,
  }
}

function describeDirection(widthError: number, trueCombos: number, available: number, f1: number): string {
  if (f1 > 0.85) return 'Close read.'
  const pct = trueCombos > 0 ? Math.abs(widthError) / trueCombos : 0
  if (Math.abs(widthError) < Math.max(8, trueCombos * 0.12)) {
    return 'About the right width, but the wrong hands.'
  }
  const size = pct > 0.6 ? 'far' : pct > 0.3 ? 'clearly' : 'slightly'
  return widthError > 0
    ? `${cap(size)} too wide: ${Math.round(widthError)} combos too many.`
    : `${cap(size)} too tight: ${Math.round(-widthError)} combos missing.`
}

const cap = (s: string): string => s[0]!.toUpperCase() + s.slice(1)

/**
 * Group nearby classes into families the user can act on. "You are missing the
 * small pairs" is usable; a list of thirty class names is not.
 */
function summariseGroups(items: readonly { name: string; combos: number }[]): string[] {
  if (items.length === 0) return []
  const families = new Map<string, number>()
  for (const it of items) {
    families.set(familyOf(it.name), (families.get(familyOf(it.name)) ?? 0) + it.combos)
  }
  return [...families.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([family, combos]) => `${family} (${Math.round(combos)} combos)`)
}

function familyOf(name: string): string {
  const info = CLASS_INFO[nameIndex(name)]!
  if (info.kind === 'pair') {
    if (info.hiRank >= 10) return 'big pairs'
    if (info.hiRank >= 6) return 'medium pairs'
    return 'small pairs'
  }
  const suited = info.kind === 'suited'
  if (info.hiRank === 12) return suited ? 'suited aces' : 'offsuit aces'
  if (info.loRank >= 8) return suited ? 'suited broadways' : 'offsuit broadways'
  if (suited && info.gap <= 1) return 'suited connectors'
  if (suited && info.gap <= 3) return 'suited gappers'
  if (suited) return 'other suited hands'
  return 'offsuit junk'
}

const nameIndexCache = new Map<string, ClassIndex>()
function nameIndex(name: string): ClassIndex {
  let i = nameIndexCache.get(name)
  if (i === undefined) {
    i = CLASS_INFO.findIndex((c) => c.name === name)
    nameIndexCache.set(name, i)
  }
  return i
}

/** One-line summary for the feedback toast. */
export function summariseAccuracy(a: RangeAccuracy): string {
  const parts = [`F1 ${a.f1.toFixed(2)}`, `you ${Math.round(a.userCombos)} combos`, `true ${Math.round(a.trueCombos)}`]
  if (a.missedGroups.length > 0) parts.push(`missing ${a.missedGroups[0]}`)
  return parts.join(' · ')
}
