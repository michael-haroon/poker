/**
 * Scoring player-type identification.
 *
 * Two things are measured, and they are different skills. Accuracy is whether the
 * tag is right. Speed is how many hands it took to get there and stay there,
 * which is the skill that actually pays: a read on hand 8 is worth far more than
 * the same read on hand 80.
 *
 * Confidence is scored with a Brier score so that being loudly wrong costs more
 * than being quietly wrong, and hedging on a read you are sure of also costs.
 */

import { ARCHETYPES, type Archetype } from '../bots/profile'

export interface Tag {
  /** Hand number the tag was set on. */
  hand: number
  archetype: Archetype
  /** 0..1. The UI offers guess / likely / sure. */
  confidence: number
  note?: string
}

export interface SeatTagHistory {
  seatIndex: number
  /** Ground truth. Null for a real-player profile with no archetype guess set. */
  truth: Archetype | null
  tags: readonly Tag[]
}

export interface TypeIdScore {
  seatIndex: number
  truth: Archetype | null
  finalTag: Archetype | null
  correct: boolean
  /** Hands until the first correct tag, null if never. */
  handsToFirstCorrect: number | null
  /**
   * Hands until the tag became correct and stayed correct. This is the number
   * that matters: flipping onto the right answer and off it again is not a read.
   */
  handsToStableCorrect: number | null
  /** Mean squared error of confidence against correctness. Lower is better. */
  brier: number | null
  /** How many times the tag changed. */
  revisions: number
}

export function scoreTypeId(history: SeatTagHistory, handsPlayed: number): TypeIdScore {
  const { seatIndex, truth, tags } = history
  const sorted = [...tags].sort((a, b) => a.hand - b.hand)
  const finalTag = sorted.length > 0 ? sorted[sorted.length - 1]!.archetype : null

  if (truth === null) {
    return {
      seatIndex, truth: null, finalTag, correct: false,
      handsToFirstCorrect: null, handsToStableCorrect: null, brier: null,
      revisions: countRevisions(sorted),
    }
  }

  let handsToFirstCorrect: number | null = null
  for (const t of sorted) {
    if (t.archetype === truth) {
      handsToFirstCorrect = t.hand
      break
    }
  }

  // Walk backwards to find where the tag last became correct and stayed correct.
  let handsToStableCorrect: number | null = null
  if (finalTag === truth) {
    handsToStableCorrect = sorted[0]!.hand
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i]!.archetype !== truth) {
        handsToStableCorrect = i + 1 < sorted.length ? sorted[i + 1]!.hand : null
        break
      }
      handsToStableCorrect = sorted[i]!.hand
    }
  }

  // Brier over the tags actually placed. An untagged seat scores nothing rather
  // than scoring badly: not guessing is not the same as guessing wrong.
  let brier: number | null = null
  if (sorted.length > 0) {
    let sum = 0
    for (const t of sorted) {
      const outcome = t.archetype === truth ? 1 : 0
      sum += (t.confidence - outcome) ** 2
    }
    brier = sum / sorted.length
  }

  return {
    seatIndex,
    truth,
    finalTag,
    correct: finalTag === truth,
    handsToFirstCorrect,
    handsToStableCorrect,
    brier,
    revisions: countRevisions(sorted),
  }
}

function countRevisions(sorted: readonly Tag[]): number {
  let n = 0
  for (let i = 1; i < sorted.length; i++) if (sorted[i]!.archetype !== sorted[i - 1]!.archetype) n++
  return n
}

export type ConfusionMatrix = Record<Archetype, Record<Archetype, number>>

export function emptyConfusion(): ConfusionMatrix {
  const m = {} as ConfusionMatrix
  for (const a of ARCHETYPES) {
    m[a] = {} as Record<Archetype, number>
    for (const b of ARCHETYPES) m[a][b] = 0
  }
  return m
}

/** Rows are the truth, columns are what the user said. */
export function addToConfusion(m: ConfusionMatrix, truth: Archetype, guess: Archetype): void {
  m[truth][guess]++
}

export interface TypeIdSummary {
  seats: number
  tagged: number
  correct: number
  accuracy: number
  medianHandsToStable: number | null
  meanBrier: number | null
  /** The mistake the user makes most, as a sentence, or null if none stands out. */
  commonestConfusion: string | null
}

export function summariseTypeId(scores: readonly TypeIdScore[]): TypeIdSummary {
  const scored = scores.filter((s) => s.truth !== null)
  const tagged = scored.filter((s) => s.finalTag !== null)
  const correct = tagged.filter((s) => s.correct)
  const stables = scored
    .map((s) => s.handsToStableCorrect)
    .filter((x): x is number => x !== null)
    .sort((a, b) => a - b)
  const briers = scored.map((s) => s.brier).filter((x): x is number => x !== null)

  const confusion = new Map<string, number>()
  for (const s of tagged) {
    if (s.correct || !s.truth || !s.finalTag) continue
    const key = `${s.truth}>${s.finalTag}`
    confusion.set(key, (confusion.get(key) ?? 0) + 1)
  }
  const worst = [...confusion.entries()].sort((a, b) => b[1] - a[1])[0]

  return {
    seats: scored.length,
    tagged: tagged.length,
    correct: correct.length,
    accuracy: tagged.length > 0 ? correct.length / tagged.length : 0,
    medianHandsToStable: stables.length > 0 ? stables[Math.floor(stables.length / 2)]! : null,
    meanBrier: briers.length > 0 ? briers.reduce((a, b) => a + b, 0) / briers.length : null,
    commonestConfusion: worst ? describeConfusion(worst[0], worst[1]) : null,
  }
}

function describeConfusion(key: string, count: number): string {
  const [truth, guess] = key.split('>') as [Archetype, Archetype]
  const advice: Partial<Record<string, string>> = {
    'LAG>MANIAC': 'Ask whether they ever fold. A competent loose-aggressive player folds to 3-bets; a maniac does not.',
    'MANIAC>LAG': 'Ask whether they ever fold. A maniac calls with anything; a competent one has a folding range.',
    'TP>TAG': 'Watch whether they raise or just call when they enter. A rock limps and calls.',
    'TAG>TP': 'Watch whether they raise or just call when they enter. A reg raises most hands it plays.',
    'LP>LAG': 'Count raises. A station almost never raises even with a strong hand.',
    'TP>LP': 'Count how often they enter a pot at all, not just how passively they play it.',
    'LP>TP': 'Count how often they enter a pot at all, not just how passively they play it.',
  }
  const hint = advice[key] ?? 'Separate the two axes: how often they play, and what they do when they do.'
  return `You called ${count} ${truth} opponent${count === 1 ? '' : 's'} a ${guess}. ${hint}`
}
