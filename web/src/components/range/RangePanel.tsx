'use client'

import { useMemo, useState } from 'react'
import { RangeGrid } from './RangeGrid'
import { blockersFrom, emptyRange, expandToCombos, comboCount, percentOfDeck, type RangeWeights, rangeFrom } from '../../engine/range'
import { topPercent } from '../../engine/ranking'
import { POSITION_OPENS, STATION_CALL, LAG_WIDE, TP_EARLY, TIGHT_STACKOFF } from '../../engine/preset-ranges'
import type { Card } from '../../engine/cards'
import { combos as comboLabel, percent } from '../../lib/format'

/**
 * Where the user commits to a read. The header is the combinatorics: how many
 * hands you are claiming this player holds, as a count and as a share of what is
 * left in the deck.
 */
export function RangePanel({
  value,
  onChange,
  heroCards,
  board,
  villainName,
  onSubmit,
  submitted,
  truth,
  busy,
  actionsTaken,
}: {
  value: RangeWeights
  onChange: (r: RangeWeights) => void
  heroCards: readonly Card[] | null
  board: readonly Card[]
  villainName: string
  onSubmit: () => void
  submitted: boolean
  truth?: RangeWeights
  busy?: boolean
  /** How many times this villain has acted in this hand. */
  actionsTaken: number
}) {
  const blockers = useMemo(() => blockersFrom(heroCards, board), [heroCards, board])
  const expanded = useMemo(() => expandToCombos(value, blockers), [value, blockers])
  const count = comboCount(expanded)
  const share = percentOfDeck(expanded, blockers)

  const apply = (r: RangeWeights) => onChange(r)

  if (actionsTaken === 0 && !submitted) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-[13px] text-bone">{villainName} has not acted yet.</p>
        <p className="text-[12px] text-bone-dim">
          Until they do, their range is every hand they could be dealt, so there is
          nothing to read. Wait for them to limp, call, raise or fold, then come
          back and put them on a range.
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <span className="text-[13px] font-semibold text-bone">
            What does {villainName} have?
          </span>
          <p className="mt-0.5 text-[11px] text-bone-dim">
            Paint the hands you think they can hold here.
          </p>
        </div>
        <div className="text-right">
          <div className="tnum text-[15px] font-semibold text-amber">{comboLabel(count)}</div>
          <div className="w-condensed tnum text-[10px] text-bone-faint">
            {percent(share / 100, 1)} of their possible hands
          </div>
        </div>
      </div>

      <RangeGrid value={value} onChange={onChange} blockers={blockers} truth={truth} readOnly={submitted} />

      {!submitted ? (
        <>
          <RangePresets onApply={apply} />

          <button
            type="button"
            onClick={onSubmit}
            disabled={count === 0 || busy}
            className="w-full rounded-[var(--radius-control)] border border-bone-faint bg-bone px-3 py-2 text-[13px] font-medium text-slate transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? 'Checking the read' : 'Lock in this read'}
          </button>
        </>
      ) : (
        <p className="text-[11px] text-bone-dim">
          The wedge in each cell is what they actually held. Your fill is what you said.
        </p>
      )}
    </div>
  )
}

/**
 * Quick starting points for a read: a top-N% slider and common ranges. Painting
 * from one of these and then trimming is how ranges get built at a real table.
 */
export function RangePresets({ onApply, id = 'top-pct' }: { onApply: (r: RangeWeights) => void; id?: string }) {
  const [topPct, setTopPct] = useState(25)
  return (
    <>
      <div className="flex items-center gap-2">
        <label className="w-condensed shrink-0 text-[11px] text-bone-dim" htmlFor={id}>
          Top {topPct}%
        </label>
        <input
          id={id}
          type="range"
          min={2}
          max={100}
          value={topPct}
          onChange={(e) => {
            const p = Number(e.target.value)
            setTopPct(p)
            onApply(topPercent(p))
          }}
          className="h-1 w-full cursor-pointer appearance-none rounded bg-rail-soft accent-amber"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {Object.entries(POSITION_OPENS).map(([pos, spec]) => (
          <PresetChip key={pos} label={pos} onClick={() => onApply(rangeFrom(spec.spec))} />
        ))}
        <PresetChip label="station calls" onClick={() => onApply(rangeFrom(STATION_CALL))} />
        <PresetChip label="loose-aggressive" onClick={() => onApply(rangeFrom(LAG_WIDE))} />
        <PresetChip label="rock opens" onClick={() => onApply(rangeFrom(TP_EARLY))} />
        <PresetChip label="stacks off" onClick={() => onApply(rangeFrom(TIGHT_STACKOFF))} />
        <PresetChip label="clear" onClick={() => onApply(emptyRange())} />
      </div>
    </>
  )
}

function PresetChip({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-condensed rounded-[var(--radius-control)] border border-rail-soft px-1.5 py-0.5 text-[11px] text-bone-dim transition-colors hover:border-rail hover:text-bone"
    >
      {label}
    </button>
  )
}
