'use client'

import { useEffect, useMemo, useState } from 'react'
import type { Action, HandState, LegalActions } from '../../engine/state/types'
import { isolationSize, potOdds, presetTo, requiredEquity, type SizePreset } from '../../engine/money'
import { money, bb as bbLabel, percent } from '../../lib/format'
import { seatAt } from '../../engine/state/types'

/**
 * Hero's controls.
 *
 * Every button says what it does and what it costs, because the price is the
 * decision. The size row is the live-game set rather than solver fractions: at
 * $1/$2 you isolate a limper for $12 to $15, and that number should be one key
 * away.
 */
export function ActionBar({
  state,
  legal,
  heroSeat,
  onAct,
  disabled,
}: {
  state: HandState
  legal: LegalActions
  heroSeat: number
  onAct: (action: Action) => void
  disabled?: boolean
}) {
  const hero = seatAt(state, heroSeat)
  const bb = state.config.bb
  const [raiseTo, setRaiseTo] = useState<number>(legal.minRaiseTo)
  const [sizing, setSizing] = useState(false)

  const canAggress = legal.canBet || legal.canRaise
  const toCall = legal.callAmount

  const presets = useMemo(() => buildPresets(state, legal, heroSeat), [state, legal, heroSeat])

  // Reset the size whenever the decision changes.
  useEffect(() => {
    setRaiseTo(presets[0]?.to ?? legal.minRaiseTo)
    setSizing(false)
  }, [state.nodeCounter, legal.minRaiseTo, presets])

  const commit = (action: Action) => {
    if (disabled) return
    onAct(action)
  }

  const submitRaise = () => {
    const clamped = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(raiseTo)))
    commit({ type: legal.canBet ? 'bet' : 'raise', to: clamped })
  }

  useKeyboard({
    disabled: !!disabled,
    onFold: () => legal.canFold && commit({ type: 'fold' }),
    onCheckCall: () =>
      legal.canCheck ? commit({ type: 'check' }) : legal.canCall && commit({ type: 'call' }),
    onRaise: () => {
      if (!canAggress) return
      if (sizing) submitRaise()
      else setSizing(true)
    },
    onPreset: (i) => {
      const p = presets[i]
      if (p && canAggress) {
        setRaiseTo(p.to)
        setSizing(true)
      }
    },
    onNudge: (delta) =>
      setRaiseTo((v) => Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, v + delta))),
    onConfirm: () => sizing && submitRaise(),
    onEscape: () => setSizing(false),
  })

  const potAfterCall = state.pot + toCall
  const raiseFraction = potAfterCall > 0 ? (raiseTo - state.currentBet) / potAfterCall : 0

  return (
    <div className="border-t border-rail-soft bg-slate-low/90 px-4 py-3 backdrop-blur">
      {sizing && canAggress ? (
        <div className="mb-3">
          <div className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="tnum text-[22px] font-semibold text-bone">{money(raiseTo)}</span>
            <span className="w-condensed tnum text-[12px] text-bone-dim">
              {bbLabel(raiseTo, bb)} · {percent(raiseFraction)} of pot · leaves{' '}
              {money(hero.stack + hero.committed - raiseTo)} behind
            </span>
          </div>
          <input
            type="range"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            step={1}
            value={raiseTo}
            onChange={(e) => setRaiseTo(Number(e.target.value))}
            className="h-1 w-full cursor-pointer appearance-none rounded bg-rail-soft accent-amber"
            aria-label="Raise size"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {presets.map((p, i) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setRaiseTo(p.to)}
                className={`w-condensed rounded-[var(--radius-control)] border px-2 py-1 text-[12px] transition-colors ${
                  raiseTo === p.to
                    ? 'border-amber bg-amber-dim/25 text-bone'
                    : 'border-rail-soft text-bone-dim hover:border-rail hover:text-bone'
                }`}
              >
                <span aria-hidden="true" className="text-bone-faint">{i + 1}</span> {p.label}{' '}
                {money(p.to)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-stretch gap-2">
        {legal.canFold ? (
          <ActionButton onClick={() => commit({ type: 'fold' })} disabled={disabled} shortcut="F">
            Fold
          </ActionButton>
        ) : null}

        {legal.canCheck ? (
          <ActionButton onClick={() => commit({ type: 'check' })} disabled={disabled} shortcut="C">
            Check
          </ActionButton>
        ) : null}

        {legal.canCall ? (
          <ActionButton onClick={() => commit({ type: 'call' })} disabled={disabled} shortcut="C">
            Call {money(toCall)}
          </ActionButton>
        ) : null}

        {/* The price, on every decision. Naming it before you act is the cheapest
            drill there is: thirty repetitions an hour and it becomes automatic. */}
        {toCall > 0 ? (
          <div className="flex flex-col justify-center pl-1">
            <span className="w-condensed tnum text-[12px] text-bone">
              you need {percent(requiredEquity(state.pot, toCall))}
            </span>
            <span className="w-condensed tnum text-[10px] text-bone-faint">
              {potOdds(state.pot, toCall).toFixed(1)} to 1 on a {money(state.pot)} pot
            </span>
          </div>
        ) : null}

        {canAggress ? (
          sizing ? (
            <ActionButton onClick={submitRaise} disabled={disabled} shortcut="Enter" emphasis>
              {legal.canBet ? 'Bet' : 'Raise to'} {money(raiseTo)}
            </ActionButton>
          ) : (
            <ActionButton onClick={() => setSizing(true)} disabled={disabled} shortcut="R" emphasis>
              {legal.canBet ? 'Bet' : 'Raise'}
            </ActionButton>
          )
        ) : null}

        {sizing ? (
          <button
            type="button"
            onClick={() => setSizing(false)}
            className="w-condensed rounded-[var(--radius-control)] px-3 text-[12px] text-bone-faint hover:text-bone"
          >
            Cancel
          </button>
        ) : null}
      </div>
    </div>
  )
}

function ActionButton({
  children,
  onClick,
  disabled,
  shortcut,
  emphasis,
}: {
  children: React.ReactNode
  onClick: () => void
  disabled?: boolean
  shortcut?: string
  emphasis?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      // The hint is a visual affordance, not part of the button's name: without
      // this a screen reader announces "Raise R" instead of "Raise".
      aria-keyshortcuts={shortcut}
      className={`group flex min-w-[112px] items-center justify-center gap-2 rounded-[var(--radius-control)] border px-4 py-2.5 text-[15px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        emphasis
          ? 'border-bone-faint bg-bone text-slate hover:bg-white'
          : 'border-rail bg-slate-high text-bone hover:border-bone-faint'
      }`}
    >
      <span>{children}</span>
      {shortcut ? (
        <span
          aria-hidden="true"
          className={`w-condensed text-[10px] ${emphasis ? 'text-slate/55' : 'text-bone-faint'}`}
        >
          {shortcut}
        </span>
      ) : null}
    </button>
  )
}

interface Preset {
  label: string
  to: number
}

/**
 * Live sizings, not solver fractions. Preflop shows the opening and isolation
 * numbers a $1/$2 player actually uses; postflop shows pot fractions.
 */
function buildPresets(state: HandState, legal: LegalActions, heroSeat: number): Preset[] {
  const hero = seatAt(state, heroSeat)
  const bb = state.config.bb
  const out: Preset[] = []
  const push = (label: string, to: number) => {
    const clamped = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(to)))
    if (!out.some((p) => p.to === clamped)) out.push({ label, to: clamped })
  }

  if (state.street === 'preflop') {
    const limpers = countLimpers(state)
    if (state.currentBet <= bb) {
      // Opening or isolating. The playbook's rule is 5bb plus 2bb per limper.
      if (limpers > 0) {
        push('iso', isolationSize(bb, limpers))
        push('iso+', isolationSize(bb, limpers + 1))
      } else {
        push('3x', bb * 3)
        push('4x', bb * 4)
        push('5x', bb * 5)
      }
    } else {
      push('3x', state.currentBet * 3)
      push('4x', state.currentBet * 4)
    }
  } else {
    for (const [label, preset] of [
      ['⅓', '1/3'],
      ['½', '1/2'],
      ['⅔', '2/3'],
      ['pot', 'pot'],
    ] as const) {
      push(
        label,
        presetTo(preset as SizePreset, {
          pot: state.pot,
          currentBet: state.currentBet,
          committed: hero.committed,
          stack: hero.stack,
        }),
      )
    }
  }
  push('all in', legal.maxRaiseTo)
  return out.slice(0, 5)
}

function countLimpers(state: HandState): number {
  let limpers = 0
  let raised = false
  for (const h of state.history) {
    if (h.street !== 'preflop') continue
    if (h.action.type === 'bet' || h.action.type === 'raise') raised = true
    else if (h.action.type === 'call' && !raised) limpers++
  }
  return limpers
}

/** Keyboard shortcuts, disabled while a text field has focus. */
function useKeyboard(handlers: {
  disabled: boolean
  onFold: () => void
  onCheckCall: () => void
  onRaise: () => void
  onPreset: (index: number) => void
  onNudge: (delta: number) => void
  onConfirm: () => void
  onEscape: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (handlers.disabled) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        if (e.key !== 'Enter' && e.key !== 'Escape') return
      }
      switch (e.key) {
        case 'f':
        case 'F':
          e.preventDefault()
          handlers.onFold()
          break
        case 'c':
        case 'C':
          e.preventDefault()
          handlers.onCheckCall()
          break
        case 'r':
        case 'R':
          e.preventDefault()
          handlers.onRaise()
          break
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
          e.preventDefault()
          handlers.onPreset(Number(e.key) - 1)
          break
        case 'ArrowLeft':
          e.preventDefault()
          handlers.onNudge(e.shiftKey ? -5 : -1)
          break
        case 'ArrowRight':
          e.preventDefault()
          handlers.onNudge(e.shiftKey ? 5 : 1)
          break
        case 'Enter':
          handlers.onConfirm()
          break
        case 'Escape':
          handlers.onEscape()
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handlers])
}
