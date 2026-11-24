'use client'

import { useCallback, useMemo, useRef } from 'react'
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
  highlight,
}: {
  value: RangeWeights
  onChange?: (next: RangeWeights) => void
  blockers?: Blockers
  /** When given, draws the true range behind the user's for comparison. */
  truth?: RangeWeights
  readOnly?: boolean
  /** Weight applied when painting. */
  brush?: number
  /** A class to ring, such as the hand the player actually held. */
  highlight?: number | null
}) {
  const dragMode = useRef<null | 'on' | 'off'>(null)
  const touched = useRef<Set<number>>(new Set())
  // The latest painted range during a drag. A fast swipe crosses several cells
  // before React re-renders, so painting from the `value` prop would drop all but
  // the last of them.
  const working = useRef<RangeWeights | null>(null)

  const liveCombos = useMemo(() => comboCountsPerClass(blockers), [blockers])
  const editable = !!onChange && !readOnly

  const paint = useCallback(
    (cls: number, mode: 'on' | 'off') => {
      if (!editable || liveCombos[cls] === 0) return
      if (touched.current.has(cls)) return
      touched.current.add(cls)
      const next = new Float32Array(working.current ?? value)
      next[cls] = mode === 'on' ? brush : 0
      working.current = next
      onChange!(next)
    },
    [editable, onChange, value, brush, liveCombos],
  )

  const toggle = (cls: number) => {
    if (!editable || liveCombos[cls] === 0) return
    const next = new Float32Array(value)
    next[cls] = value[cls]! > 0 ? 0 : brush
    onChange!(next)
  }

  /** The cell under a pointer. Touch pointers stay bound to the cell they started
   * on, so the target is useless mid-swipe; hit-test the coordinates instead. */
  const cellAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-cls]')
    if (!el) return null
    const cls = Number(el.dataset.cls)
    return Number.isFinite(cls) ? cls : null
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (!editable || (e.pointerType === 'mouse' && e.button !== 0)) return
    const cls = cellAt(e.clientX, e.clientY)
    if (cls === null || liveCombos[cls] === 0) return
    e.preventDefault()
    // Touch input is implicitly captured by the cell it started on. Release it so
    // moves and the grid's leave event follow the finger.
    const target = e.target as Element
    if (target.hasPointerCapture?.(e.pointerId)) target.releasePointerCapture(e.pointerId)
    const mode: 'on' | 'off' = value[cls]! > 0 ? 'off' : 'on'
    touched.current = new Set()
    working.current = null
    dragMode.current = mode
    paint(cls, mode)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragMode.current) return
    const cls = cellAt(e.clientX, e.clientY)
    if (cls !== null) paint(cls, dragMode.current)
  }

  const endDrag = () => {
    dragMode.current = null
    working.current = null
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
      const ringed = highlight === cls

      cells.push(
        <button
          key={`${row}-${col}`}
          type="button"
          data-cls={cls}
          aria-disabled={readOnly || dead}
          aria-pressed={weight > 0}
          tabIndex={readOnly || dead ? -1 : 0}
          // Pointer painting is handled on the grid. This only fires for keyboard
          // activation, where detail is 0, so a tap does not toggle twice.
          onClick={(e) => {
            if (e.detail === 0) toggle(cls)
          }}
          title={`${info.name} · ${comboLabel(live)}${truth ? ` · true weight ${(trueWeight * 100).toFixed(0)}%` : ''}`}
          className={`relative flex aspect-square select-none flex-col items-center justify-center border text-[9px] leading-none max-sm:text-[10px] transition-colors ${
            dead
              ? 'border-transparent bg-slate-low/40 text-bone-faint/40'
              : weight > 0
                ? 'border-amber/70 text-bone'
                : 'border-rail-soft/70 text-bone-faint hover:border-rail'
          } ${readOnly || dead ? 'cursor-default' : 'cursor-pointer'} ${
            ringed ? 'z-10 outline outline-2 -outline-offset-1 outline-bone' : ''
          }`}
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
      // Without this a swipe across the grid scrolls the page instead of painting.
      style={{ touchAction: editable ? 'none' : 'auto' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={endDrag}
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
