'use client'

import { money } from '../../lib/format'

/**
 * A bet in front of a seat. Live rooms use $1 white, $5 red, $25 green, $100
 * black, so the stack you see tells you the size before you read the number.
 */
export function BetStack({ amount, align = 'center' }: { amount: number; align?: 'center' | 'start' }) {
  if (amount <= 0) return null
  const colour = amount >= 100 ? '#1b2226' : amount >= 25 ? '#3e6b4c' : amount >= 5 ? '#8c3a33' : '#c8c3b6'
  const border = amount >= 100 ? '#46545b' : amount >= 25 ? '#5e9070' : amount >= 5 ? '#b0564c' : '#8d8878'
  return (
    <div className={`flex items-center gap-1.5 ${align === 'center' ? 'justify-center' : ''}`}>
      <span
        className="inline-block h-3 w-3 rounded-full"
        style={{ backgroundColor: colour, boxShadow: `inset 0 0 0 1.5px ${border}` }}
      />
      <span className="w-condensed tnum text-[12px] font-medium text-bone">{money(amount)}</span>
    </div>
  )
}
