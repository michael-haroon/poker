'use client'

/**
 * User settings. Small enough for localStorage, and worth persisting separately
 * from hand history so clearing one does not clear the other.
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { GearFrequency } from '../bots/modes'
import type { Archetype } from '../bots/profile'
import type { Position } from '../engine/positions'
import type { Street } from '../engine/state/types'

/**
 * What the session is drilling.
 *
 * `readAndPlay` is the full exercise: types are hidden and you work them out while
 * you play. `playKnown` hands you the answer and asks only how you act on it,
 * which is the right drill when your reads are fine and your discipline is not.
 */
export type TrainerMode = 'readAndPlay' | 'playKnown'

export const MODE_LABELS: Readonly<Record<TrainerMode, string>> = {
  readAndPlay: 'Read them and play',
  playKnown: 'Play against known types',
}

export const MODE_BLURB: Readonly<Record<TrainerMode, string>> = {
  readAndPlay:
    'Types are hidden. Work out who you are facing from how they play, put them on ranges, and act on it. The full exercise.',
  playKnown:
    'Everyone is labelled from the first hand, gear changes included. No tagging, no range guessing. Just how you play against a player you already understand.',
}

export type StartStreet = Extract<Street, 'preflop' | 'flop' | 'turn' | 'river'>

export const START_STREET_LABELS: Readonly<Record<StartStreet, string>> = {
  preflop: 'Play from the start',
  flop: 'Start on the flop',
  turn: 'Start on the turn',
  river: 'Start on the river',
}

/** Common live stack depths, in big blinds. */
export const STACK_DEPTHS = [40, 75, 100, 150, 250] as const

export const STACK_DEPTH_NOTES: Readonly<Record<number, string>> = {
  40: 'Short. Most postflop skill has nowhere to go, which is the leak your session review put first.',
  75: 'Shallow but playable.',
  100: 'The standard reference depth.',
  150: 'Deep enough for implied odds and three streets of value.',
  250: 'Very deep. River decisions get expensive.',
}

export type Speed = 'instant' | 'fast' | 'normal' | 'slow'

/** Milliseconds between bot actions. Instant means no pause at all. */
export const SPEED_DELAY: Readonly<Record<Speed, number>> = {
  instant: 0,
  fast: 180,
  normal: 450,
  slow: 900,
}

export type FeedbackTiming = 'instant' | 'endOfHand'

export interface TableComposition {
  kind: 'archetypes' | 'players'
  /** How many of each archetype to seat. */
  archetypes: Record<Archetype, number>
  /** Notebook player ids to seat, when kind is 'players'. */
  playerIds: string[]
}

export interface Settings {
  mode: TrainerMode
  /** Drill one position, or let the button rotate as it does at a real table. */
  heroPosition: Position | 'rotate'
  startStreet: StartStreet
  /** Applies to hero and scales the opponents so the whole table matches. */
  stackDepthBb: number
  sb: number
  bb: number
  straddle: number | null
  seats: 6 | 9
  composition: TableComposition
  gearFrequency: GearFrequency
  speed: Speed
  /** Pause after each hand for review, rather than dealing straight on. */
  stopAtEndOfHand: boolean
  /** Keep watching after hero folds. Showdowns are the only labelled data. */
  watchFoldedHands: boolean
  feedbackTiming: FeedbackTiming
  /** Apply the position-based equity realisation heuristic in EV numbers. */
  useRealisationFactor: boolean
  fourColourDeck: boolean
  reducedMotion: boolean
  /** Show the tagging and range drills at all. */
  drillTagging: boolean
  drillRanges: boolean
  seed: number
}

export const DEFAULT_SETTINGS: Settings = {
  mode: 'readAndPlay',
  heroPosition: 'rotate',
  startStreet: 'preflop',
  stackDepthBb: 150,
  sb: 1,
  bb: 2,
  straddle: null,
  seats: 9,
  composition: {
    kind: 'archetypes',
    // The lineup the session review describes: mostly stations, one wild player,
    // a couple of rocks, one reg.
    archetypes: { LP: 3, MANIAC: 1, LAG: 1, TP: 2, TAG: 1 },
    playerIds: [],
  },
  gearFrequency: 'normal',
  speed: 'normal',
  stopAtEndOfHand: true,
  watchFoldedHands: true,
  feedbackTiming: 'instant',
  useRealisationFactor: true,
  fourColourDeck: true,
  reducedMotion: false,
  drillTagging: true,
  drillRanges: true,
  seed: 20260918,
}

interface SettingsStore extends Settings {
  set<K extends keyof Settings>(key: K, value: Settings[K]): void
  setStakes(sb: number, bb: number): void
  reset(): void
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (key, value) => set({ [key]: value } as Partial<Settings>),
      setStakes: (sb, bb) => set({ sb, bb }),
      reset: () => set({ ...DEFAULT_SETTINGS }),
    }),
    { name: 'poker-trainer-settings', version: 1 },
  ),
)

export const totalSeatsInComposition = (c: TableComposition): number =>
  c.kind === 'players' ? c.playerIds.length : Object.values(c.archetypes).reduce((a, b) => a + b, 0)
