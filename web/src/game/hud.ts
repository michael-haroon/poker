/**
 * The counts a player keeps on an opponent by watching: what a HUD would show.
 *
 * Only the tally is automated. Turning "stabbed 5 of 6 checked pots" into a read
 * stays the user's job, which is the whole point of blind mode.
 */

import type { ActionRecord, HandState, Street } from '../engine/state/types'
import { formatCards } from '../engine/cards'
import { actionPhrase } from '../lib/format'

export interface Tally {
  n: number
  of: number
}

export interface HudStats {
  handsSeen: number
  /** Voluntarily put money in preflop. */
  vpip: Tally
  /** Raised preflop. */
  pfr: Tally
  /** Bet the flop as the preflop raiser when given the chance. */
  cbet: Tally
  /** Folded when facing a bet after the flop. */
  foldToBet: Tally
  /** Raised after having checked on the same street. */
  checkRaise: Tally
  /** Bet when everyone before them on the street had checked. */
  stab: Tally
  /** Recent hands they played, with the cards they held. */
  shown: { hand: number; cards: string; line: string }[]
}

const t0 = (): Tally => ({ n: 0, of: 0 })
// The reducer records all-ins as the bet, raise or call they amount to.
const isAggro = (h: ActionRecord) => h.action.type === 'bet' || h.action.type === 'raise'

export function emptyHud(): HudStats {
  return { handsSeen: 0, vpip: t0(), pfr: t0(), cbet: t0(), foldToBet: t0(), checkRaise: t0(), stab: t0(), shown: [] }
}

const STREET_SHORT: Partial<Record<Street, string>> = { preflop: 'Pre', flop: 'Flop', turn: 'Turn', river: 'River' }

/** One seat's line through a hand, street by street. */
export function lineOf(history: readonly ActionRecord[], seat: number): string {
  const parts: string[] = []
  for (const street of ['preflop', 'flop', 'turn', 'river'] as const) {
    const acts = history.filter((h) => h.seat === seat && h.street === street && h.action.type !== 'post')
    if (acts.length === 0) continue
    parts.push(`${STREET_SHORT[street]}: ${acts.map((h) => actionPhrase(h.action.type, h.amount, h.action.to, h.facingBet)).join(', ')}`)
  }
  return parts.join(' · ')
}

/**
 * Fold one finished hand into a seat's HUD. `handNumber` labels the shown-hands
 * log. Mutates and returns `hud`.
 */
export function addHand(hud: HudStats, final: HandState, seat: number, handNumber: number): HudStats {
  const s = final.seats[seat]
  if (!s || s.status === 'out') return hud
  hud.handsSeen++
  const h = final.history
  const pre = h.filter((x) => x.street === 'preflop' && x.action.type !== 'post')
  const mine = pre.filter((x) => x.seat === seat)
  const entered = mine.some((x) => x.action.type === 'call' || isAggro(x))
  const raised = mine.some(isAggro)
  hud.vpip.of++
  hud.pfr.of++
  if (entered) hud.vpip.n++
  if (raised) hud.pfr.n++

  let lastPreRaiser: number | null = null
  for (const x of pre) if (isAggro(x)) lastPreRaiser = x.seat

  for (const street of ['flop', 'turn', 'river'] as const) {
    const acts = h.filter((x) => x.street === street)
    let checkedThisStreet = false
    for (let i = 0; i < acts.length; i++) {
      const x = acts[i]!
      if (x.seat !== seat) continue
      const before = acts.slice(0, i)
      const nobodyBet = before.every((b) => b.action.type === 'check')
      if (street === 'flop' && lastPreRaiser === seat && nobodyBet && !checkedThisStreet) {
        hud.cbet.of++
        if (isAggro(x)) hud.cbet.n++
      }
      if (nobodyBet && before.length > 0 && x.facingBet === 0) {
        hud.stab.of++
        if (isAggro(x)) hud.stab.n++
      }
      if (x.facingBet > 0) {
        hud.foldToBet.of++
        if (x.action.type === 'fold') hud.foldToBet.n++
        if (checkedThisStreet) {
          hud.checkRaise.of++
          if (x.action.type === 'raise') hud.checkRaise.n++
        }
      }
      if (x.action.type === 'check') checkedThisStreet = true
    }
  }

  if (entered && s.holeCards) {
    hud.shown.unshift({ hand: handNumber, cards: formatCards(s.holeCards), line: lineOf(h, seat) })
    if (hud.shown.length > 8) hud.shown.length = 8
  }
  return hud
}
