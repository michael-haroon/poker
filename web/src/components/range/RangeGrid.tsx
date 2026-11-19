'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { CLASS_INFO, COMBOS_OF_CLASS, NUM_CLASSES, RANKS_HI_LIST } from './grid-data'
import type { Blockers, RangeWeights } from '../../engine/range'
import { COMBO_HI, COMBO_LO } from '../../engine/hand-classes'
import { combos as comboLabel } from '../../lib/format'

/**
 * The 13x13 grid.
 *
 * Every cell carries its remaining combination count after blockers, because
 * counting combos is the skill: a king on the board turns pocket kings from six
 * combos into three, and a range read that ignores that is arithmetic done wrong.
 * Colour is deliberately the secondary channel here; the number is the content.
 */
export function RangeGrid({
  value,
  onChange,
  blockers,
  truth,
  readOnly,
  brush = 1,
}: {
  value: RangeWeights
  onChange?: (next: RangeWeights) => void
  blockers?: Blockers
  /** When given, draws the true range behind the user's for comparison. */
  truth?: RangeWeights
  readOnly?: boolean
  /** Weight applied when painting. */
  brush?: number
}) {
  const [dragging, setDragging] = useState<null | 'on' | 'off'>(null)
  const touched = useRef<Set<number>>(new Set())

  const liveCombos = useMemo(() => comboCountsPerClass(blockers), [blockers])

  const paint = useCallback(
    (cls: number, mode: 'on' | 'off') => {
      if (!onChange || readOnly) return
      if (touched.current.has(cls)) return
      touched.current.add(cls)
      const next = new Float32Array(value)
      next[cls] = mode === 'on' ? brush : 0
      onChange(next)
    },
    [onChange, readOnly, value, brush],
  )

  const start = (cls: number) => {
    if (readOnly) return
    const mode: 'on' | 'off' = value[cls]! > 0 ? 'off' : 'on'
    touched.current = new Set()
    setDragging(mode)
    paint(cls, mode)
  }

  const cells: React.ReactNode[] = []
  for (let row = 0; row < 13; row++) {
    for (let col = 0; col < 13; col++) {
      const cls = classAt(row, col)
      const info = CLASS_INFO[cls]!
      const weight = value[cls]!
      const live = liveCombos[cls]!
      const trueWeight = truth ? truth[cls]! : 0
      const dead = live === 0

      cells.push(
        <button
          key={`${row}-${col}`}
          type="button"
          disabled={readOnly || dead}
          onMouseDown={() => start(cls)}
          onMouseEnter={() => dragging && paint(cls, dragging)}
          title={`${info.name} · ${comboLabel(live)}${truth ? ` · true weight ${(trueWeight * 100).toFixed(0)}%` : ''}`}
          className={`relative flex aspect-square select-none flex-col items-center justify-center border text-[9px] leading-none max-sm:text-[10px] transition-colors ${
            dead
              ? 'border-transparent bg-slate-low/40 text-bone-faint/40'
              : weight > 0
                ? 'border-amber/70 text-bone'
                : 'border-rail-soft/70 text-bone-faint hover:border-rail'
          } ${readOnly || dead ? 'cursor-default' : 'cursor-pointer'}`}
          style={{
            backgroundColor:
              weight > 0 ? `rgb(224 165 38 / ${0.16 + 0.42 * weight})` : undefined,
          }}
        >
          {/* The true range sits behind as a corner wedge, so a comparison reads
              as "what I said" against "what was there" without two grids. */}
          {truth && trueWeight > 0.02 ? (
            <span
              aria-hidden
              className="absolute top-0 right-0 border-t-[7px] border-l-[7px] border-l-transparent"
              style={{ borderTopColor: `rgb(232 228 218 / ${0.25 + 0.6 * trueWeight})` }}
            />
          ) : null}
          <span className="w-condensed font-semibold">{info.name}</span>
          {!dead ? <span className="w-condensed tnum opacity-70">{live}</span> : null}
        </button>,
      )
    }
  }

  return (
    <div
      className="grid grid-cols-13 gap-[1px]"
      onMouseUp={() => setDragging(null)}
      onMouseLeave={() => setDragging(null)}
      role="group"
      aria-label="Hand range grid"
    >
      {cells}
    </div>
  )
}

/**
 * Grid position to class index, built once. Pairs sit on the diagonal, suited
 * hands above it, offsuit below.
 */
const CLASS_AT: Int16Array = (() => {
  const t = new Int16Array(169).fill(-1)
  for (let i = 0; i < NUM_CLASSES; i++) {
    const info = CLASS_INFO[i]!
    t[info.row * 13 + info.col] = i
  }
  return t
})()

function classAt(row: number, col: number): number {
  const i = CLASS_AT[row * 13 + col]!
  if (i < 0) throw new Error(`no class at ${row},${col}`)
  return i
}

/** Live combos per class, after removing blocked cards. */
function comboCountsPerClass(blockers?: Blockers): number[] {
  const out: number[] = []
  for (let cls = 0; cls < NUM_CLASSES; cls++) {
    let n = 0
    for (const ci of COMBOS_OF_CLASS[cls]!) {
      if (blockers && (blockers[COMBO_HI[ci]!] || blockers[COMBO_LO[ci]!])) continue
      n++
    }
    out.push(n)
  }
  return out
}

export { RANKS_HI_LIST }
