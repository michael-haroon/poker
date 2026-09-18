/**
 * Card representation: a Card is an integer 0..51.
 *   rank = card >> 2   (0 = deuce ... 12 = ace)
 *   suit = card & 3    (0 = clubs, 1 = diamonds, 2 = hearts, 3 = spades)
 *
 * This packing makes rank/suit extraction two machine ops, which matters in the
 * Monte Carlo hot loop. Rank ordering is ascending by strength so numeric
 * comparison of ranks is comparison of poker strength.
 */

export type Card = number

export const RANK_CHARS = '23456789TJQKA' // index 0..12, ascending strength
export const SUIT_CHARS = 'cdhs' // index 0..3
export const NUM_CARDS = 52

/** Rank order used by poker hand notation and the 13x13 grid: high to low. */
export const RANKS_HI = 'AKQJT98765432'

export const rankOf = (c: Card): number => c >> 2
export const suitOf = (c: Card): number => c & 3
export const makeCard = (rank: number, suit: number): Card => (rank << 2) | suit

export const rankChar = (rank: number): string => RANK_CHARS[rank]!
export const suitChar = (suit: number): string => SUIT_CHARS[suit]!

/** Full ordered deck, 0..51. */
export const FULL_DECK: readonly Card[] = Array.from({ length: NUM_CARDS }, (_, i) => i)

export function formatCard(c: Card): string {
  return rankChar(rankOf(c)) + suitChar(suitOf(c))
}

export function formatCards(cards: ArrayLike<Card>): string {
  let out = ''
  for (let i = 0; i < cards.length; i++) out += (i ? ' ' : '') + formatCard(cards[i]!)
  return out
}

/** Parse "As", "Td", "2c". Case-insensitive on the suit, rank must be upper or lower. */
export function parseCard(s: string): Card {
  if (s.length !== 2) throw new Error(`bad card string: ${JSON.stringify(s)}`)
  const r = RANK_CHARS.indexOf(s[0]!.toUpperCase())
  const su = SUIT_CHARS.indexOf(s[1]!.toLowerCase())
  if (r < 0 || su < 0) throw new Error(`bad card string: ${JSON.stringify(s)}`)
  return makeCard(r, su)
}

/** Parse "AsKd" or "As Kd" or "As,Kd" into cards. */
export function parseCards(s: string): Card[] {
  const cleaned = s.replace(/[\s,]/g, '')
  if (cleaned.length % 2 !== 0) throw new Error(`bad card list: ${JSON.stringify(s)}`)
  const out: Card[] = []
  for (let i = 0; i < cleaned.length; i += 2) out.push(parseCard(cleaned.slice(i, i + 2)))
  return out
}

/** 52-bit set of cards as a pair of 32-bit ints is overkill; we use a boolean mask. */
export type CardMask = Uint8Array // length 52, 1 = used

export function maskOf(cards: Iterable<Card>): CardMask {
  const m = new Uint8Array(NUM_CARDS)
  for (const c of cards) m[c] = 1
  return m
}
