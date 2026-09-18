'use client'

import type { HandState } from '../../engine/state/types'
import { POSITION_LABELS } from '../../engine/positions'
import { actionPhrase, money } from '../../lib/format'
import type { SeatView } from '../../store/game-store'

const STREET_LABEL: Record<string, string> = {
  preflop: 'Preflop',
  flop: 'Flop',
  turn: 'Turn',
  river: 'River',
}

/** The hand as it happened, in words, so a read can be traced back to evidence. */
export function HandHistory({
  state,
  seatViews,
}: {
  state: HandState
  seatViews: readonly SeatView[]
}) {
  const byStreet = new Map<string, typeof state.history>()
  for (const h of state.history) {
    const list = byStreet.get(h.street) ?? []
    byStreet.set(h.street, [...list, h] as typeof state.history)
  }

  return (
    <div className="flex flex-col gap-2.5">
      {(['preflop', 'flop', 'turn', 'river'] as const).map((street) => {
        const actions = byStreet.get(street)
        if (!actions || actions.length === 0) return null
        return (
          <div key={street}>
            <div className="mb-1 flex items-baseline gap-2">
              <span className="text-[12px] font-semibold text-bone">{STREET_LABEL[street]}</span>
              {street !== 'preflop' ? (
                <span className="w-condensed text-[10px] text-bone-faint">
                  {boardAt(state, street)}
                </span>
              ) : null}
            </div>
            <ul className="flex flex-col gap-0.5">
              {actions.map((a, i) => (
                <li key={i} className="w-condensed text-[11px] text-bone-dim">
                  <span className={a.seat === 0 ? 'text-bone' : ''}>
                    {seatViews[a.seat]?.name ?? `Seat ${a.seat + 1}`}
                  </span>
                  <span className="text-bone-faint"> ({POSITION_LABELS[a.position]}) </span>
                  {actionPhrase(a.action.type, a.amount, a.action.to, a.facingBet)}
                </li>
              ))}
            </ul>
          </div>
        )
      })}

      {state.awards.length > 0 ? (
        <div className="border-t border-rail-soft pt-2">
          <div className="mb-1 text-[12px] font-semibold text-bone">Result</div>
          <ul className="flex flex-col gap-0.5">
            {state.awards.map((a, i) => (
              <li key={i} className="w-condensed text-[11px] text-bone-dim">
                {seatViews[a.seat]?.name ?? `Seat ${a.seat + 1}`} wins {money(a.amount)}
                {a.description ? ` with ${a.description.toLowerCase()}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function boardAt(state: HandState, street: 'flop' | 'turn' | 'river'): string {
  const n = street === 'flop' ? 3 : street === 'turn' ? 4 : 5
  return state.board
    .slice(0, n)
    .map((c) => `${'23456789TJQKA'[c >> 2]}${'cdhs'[c & 3]}`)
    .join(' ')
}
