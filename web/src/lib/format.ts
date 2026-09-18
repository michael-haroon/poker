/** Display helpers. Kept separate from engine/money so the engine stays pure. */

import { RANK_CHARS, rankOf, suitOf, type Card } from '../engine/cards'

export const SUIT_GLYPHS = ['♣', '♦', '♥', '♠'] as const // c d h s
export const SUIT_KEYS = ['c', 'd', 'h', 's'] as const

export const suitGlyph = (card: Card): string => SUIT_GLYPHS[suitOf(card)]!
export const suitKey = (card: Card): 'c' | 'd' | 'h' | 's' => SUIT_KEYS[suitOf(card)]!
export const rankLabel = (card: Card): string => RANK_CHARS[rankOf(card)]!

/** Money, rounded to the dollar. Live games do not deal in cents. */
export const money = (n: number): string =>
  `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString()}`

/** Signed money, for results where the sign is the point. */
export const signedMoney = (n: number): string => {
  const rounded = Math.round(n)
  if (rounded === 0) return '$0'
  return `${rounded > 0 ? '+' : '-'}$${Math.abs(rounded).toLocaleString()}`
}

/** Exact enough for EV, which is often a fraction of a dollar. */
export const preciseMoney = (n: number): string => {
  const abs = Math.abs(n)
  const digits = abs < 10 ? 2 : abs < 100 ? 1 : 0
  return `${n < 0 ? '-' : ''}$${abs.toFixed(digits)}`
}

export const bb = (amount: number, bigBlind: number): string => `${(amount / bigBlind).toFixed(1)}bb`

export const signedBb = (amount: number, bigBlind: number): string => {
  const v = amount / bigBlind
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}bb`
}

export const percent = (fraction: number, digits = 0): string => `${(fraction * 100).toFixed(digits)}%`

/** "3 combos", "1 combo". */
export const combos = (n: number): string => {
  const rounded = Math.round(n * 10) / 10
  const shown = Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)
  return `${shown} combo${rounded === 1 ? '' : 's'}`
}

/** Plain-language action text for the history panel. */
export function actionPhrase(
  type: string,
  amount: number,
  to: number | undefined,
  facingBet: number,
): string {
  switch (type) {
    case 'fold':
      return 'folds'
    case 'check':
      return 'checks'
    case 'call':
      return `calls ${money(amount)}`
    case 'bet':
      return `bets ${money(to ?? amount)}`
    case 'raise':
      return facingBet > 0 ? `raises to ${money(to ?? amount)}` : `bets ${money(to ?? amount)}`
    default:
      return type
  }
}
