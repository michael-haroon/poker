'use client'

/**
 * User settings. Small enough for localStorage, and worth persisting separately
 * from hand history so clearing one does not clear the other.
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { GearFrequency } from '../bots/modes'
import type { Archetype } from '../bots/profile'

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
  sb: number
  bb: number
  straddle: number | null
  heroBuyInBb: number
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
  sb: 1,
  bb: 2,
  straddle: null,
  heroBuyInBb: 150,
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
