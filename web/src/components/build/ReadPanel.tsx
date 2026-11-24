'use client'

import { useMemo } from 'react'
import type { Profile } from '../../bots/profile'
import type { Card } from '../../engine/cards'
import { blockersFrom, comboCount, expandToCombos, percentOfDeck, type RangeWeights } from '../../engine/range'
import type { HudStats } from '../../game/hud'
import { combos as comboLabel, percent } from '../../lib/format'
import { RangeGrid } from '../range/RangeGrid'
import { RangePresets } from '../range/RangePanel'
import { OpponentNotes } from './OpponentNotes'

export interface ReadTab {
  seat: number
  name: string
  profile: Profile
  /** A read is owed for this opponent before play continues. */
  required: boolean
  locked: boolean
  /** Their line through the hand so far. */
  line: string
}

/**
 * Where the reads get built. One tab per opponent still in the hand; the ones
 * that owe a read are marked, and the grid starts from your last read of them so
 * each update is a narrowing rather than a repaint.
 */
export function ReadPanel({
  tabs,
  focusSeat,
  onFocus,
  value,
  onChange,
  onLock,
  heroCards,
  board,
  hud,
  scouted,
  reading,
}: {
  tabs: readonly ReadTab[]
  focusSeat: number | null
  onFocus: (seat: number) => void
  value: RangeWeights | null
  onChange: (r: RangeWeights) => void
  onLock: () => void
  heroCards: readonly Card[] | null
  board: readonly Card[]
  hud: HudStats | null
  scouted: boolean
  reading: boolean
}) {
  const blockers = useMemo(() => blockersFrom(heroCards, board), [heroCards, board])
  const focus = tabs.find((t) => t.seat === focusSeat) ?? tabs[0] ?? null
  const expanded = useMemo(() => (value ? expandToCombos(value, blockers) : null), [value, blockers])
  const count = expanded ? comboCount(expanded) : 0
  const share = expanded ? percentOfDeck(expanded, blockers) : 0
  const owed = tabs.filter((t) => t.required && !t.locked).length

  if (!focus || !value) {
    return <p className="text-[12px] text-bone-dim">Nobody is left in the hand to read.</p>
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Opponents">
        {tabs.map((t) => (
          <button
            key={t.seat}
            type="button"
            role="tab"
            aria-selected={t.seat === focus.seat}
            onClick={() => onFocus(t.seat)}
            className={`flex items-center gap-1 rounded-[var(--radius-control)] border px-2 py-1 text-[12px] transition-colors ${
              t.seat === focus.seat ? 'border-amber text-bone' : 'border-rail-soft text-bone-dim hover:text-bone'
            }`}
          >
            {t.required && !t.locked ? <span aria-label="read owed" className="h-1.5 w-1.5 rounded-full bg-amber" /> : null}
            {t.required && t.locked ? <span aria-label="read locked" className="text-[10px] text-bone-faint">✓</span> : null}
            {t.name}
          </button>
        ))}
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-semibold text-bone">What does {focus.name} have?</span>
          <div className="text-right">
            <span className="tnum text-[15px] font-semibold text-amber">{comboLabel(count)}</span>
            <span className="w-condensed tnum ml-1.5 text-[10px] text-bone-faint">{percent(share / 100, 1)}</span>
          </div>
        </div>
        <p className="mt-0.5 text-[11px] text-bone-dim">{focus.line || 'No action yet.'}</p>
      </div>

      <RangeGrid value={value} onChange={onChange} blockers={blockers} />
      <RangePresets onApply={onChange} id={`top-pct-${focus.seat}`} />

      {reading && focus.required && !focus.locked ? (
        <button
          type="button"
          onClick={onLock}
          disabled={count === 0}
          className="w-full rounded-[var(--radius-control)] border border-bone-faint bg-bone px-3 py-2 text-[13px] font-medium text-slate transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          Lock in {focus.name}
          {owed > 1 ? ` (${owed - 1} more after)` : ''}
        </button>
      ) : reading && owed > 0 ? (
        <p className="text-[11px] text-bone-faint">
          {focus.name} has not acted since your last read, so this one carries forward. Edit it if you want, then lock in
          the marked opponents.
        </p>
      ) : (
        <p className="text-[11px] text-bone-faint">
          Your read carries forward. You will be asked to update it after {focus.name} acts again.
        </p>
      )}

      <div className="border-t border-rail-soft pt-2">
        <OpponentNotes profile={focus.profile} hud={hud} scouted={scouted} />
      </div>
    </div>
  )
}
