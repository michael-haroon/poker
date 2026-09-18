/**
 * Side pot construction.
 *
 * Pots are built from totalCommitted levels: every distinct all-in amount forms
 * a layer, and only players who reached that layer are eligible for it. Folded
 * players' chips stay in the pot but they win nothing.
 */

import type { HandState, SidePot, SeatState } from './types'

/**
 * Build the pot structure. `contributions` maps seat index to total committed.
 * Eligible seats are those still in the hand (not folded) who reached the layer.
 */
export function buildPots(seats: readonly SeatState[]): SidePot[] {
  const contenders = seats.filter((s) => s.status === 'active' || s.status === 'allin')
  if (contenders.length === 0) return []

  // Distinct commitment levels among contenders, ascending. Folded players can
  // only ever add dead money to layers at or below their own contribution.
  const levels = [...new Set(contenders.map((s) => s.totalCommitted))]
    .filter((l) => l > 0)
    .sort((a, b) => a - b)

  const pots: SidePot[] = []
  let previous = 0
  for (const level of levels) {
    const layer = level - previous
    let amount = 0
    for (const s of seats) {
      if (s.totalCommitted <= previous) continue
      amount += Math.min(layer, s.totalCommitted - previous)
    }
    const eligible = contenders.filter((s) => s.totalCommitted >= level).map((s) => s.seatIndex)
    if (amount > 0) pots.push({ amount, eligible, cap: level })
    previous = level
  }

  // Merge adjacent pots with identical eligibility so the UI shows one main pot
  // rather than a stack of layers that pay out to the same people.
  const merged: SidePot[] = []
  for (const p of pots) {
    const last = merged[merged.length - 1]
    if (last && sameSeats(last.eligible, p.eligible)) {
      merged[merged.length - 1] = { amount: last.amount + p.amount, eligible: last.eligible, cap: p.cap }
    } else {
      merged.push(p)
    }
  }
  return merged
}

function sameSeats(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Total chips in all pots, for the chip-conservation invariant. */
export const totalInPots = (pots: readonly SidePot[]): number =>
  pots.reduce((n, p) => n + p.amount, 0)

/**
 * Chip conservation: every chip is either in a stack or committed to the pot.
 * Asserted after every action in tests, because a betting engine that silently
 * creates or destroys chips will produce plausible-looking but wrong EV numbers
 * forever.
 */
export function totalChips(state: HandState): number {
  let stacks = 0
  for (const s of state.seats) stacks += s.stack
  let awarded = 0
  for (const a of state.awards) awarded += a.amount
  // While the hand is live, `pot` equals the sum of totalCommitted and no awards
  // have been paid, so this is stacks + chips in the middle. Once the pots are
  // awarded the winnings are already inside the stacks, and subtracting the
  // awarded total removes the double count. totalCommitted is deliberately left
  // alone: it is the historical record the review screen and side pots read.
  return stacks + state.pot - awarded
}
