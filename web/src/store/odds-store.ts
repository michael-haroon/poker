'use client'

/**
 * The price drill's filters and running tally. Persisted on its own so clearing
 * the reads trainer's history does not wipe it, and the other way round.
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DRAW_KINDS, type DrawKind, type DrillStreet, type Grade, type Side, type StreetFilter } from '../drills/odds'

export interface Tally {
  n: number
  right: number
  close: number
  wrong: number
}

const EMPTY: Tally = { n: 0, right: 0, close: 0, wrong: 0 }

/**
 * Keyed `${side}|${street}|${draw}`. Preflop spots use `preflop` as the draw for
 * all ins and `raise` for calls with stacks behind.
 */
export type TallyKey = `${Side}|${DrillStreet}|${DrawKind | 'preflop' | 'raise'}`

interface OddsStore {
  sides: Side[]
  streets: StreetFilter[]
  draws: DrawKind[]
  tallies: Partial<Record<TallyKey, Tally>>
  toggle(field: 'sides' | 'streets' | 'draws', value: string): void
  record(key: TallyKey, grade: Grade): void
  resetTallies(): void
}

/** Toggle membership, but never leave a filter empty. */
function toggled<T>(list: readonly T[], v: T): T[] {
  if (list.includes(v)) return list.length > 1 ? list.filter((x) => x !== v) : [...list]
  return [...list, v]
}

export const useOdds = create<OddsStore>()(
  persist(
    (set) => ({
      sides: ['bet', 'call'],
      streets: ['flop', 'turn'],
      draws: [...DRAW_KINDS],
      tallies: {},
      toggle: (field, value) => set((s) => ({ [field]: toggled(s[field] as string[], value) }) as Partial<OddsStore>),
      record: (key, grade) =>
        set((s) => {
          const t = { ...(s.tallies[key] ?? EMPTY) }
          t.n++
          t[grade]++
          return { tallies: { ...s.tallies, [key]: t } }
        }),
      resetTallies: () => set({ tallies: {} }),
    }),
    { name: 'poker-trainer-odds', version: 1 },
  ),
)

export function sumTallies(ts: readonly (Tally | undefined)[]): Tally {
  const out = { ...EMPTY }
  for (const t of ts) {
    if (!t) continue
    out.n += t.n
    out.right += t.right
    out.close += t.close
    out.wrong += t.wrong
  }
  return out
}
