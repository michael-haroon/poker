/**
 * 7-card (and 5/6-card) poker hand evaluator, bitmask based, allocation free.
 *
 * Returns a single integer score; higher is better. Scores are comparable
 * across hands of the same card count and across 5/6/7 cards.
 *
 *   score = category << 20 | c0 << 16 | c1 << 12 | c2 << 8 | c3 << 4 | c4
 *
 * where c0..c4 are rank indices (0 = deuce .. 12 = ace) in descending
 * significance for the category. Unused components are 0. Straights encode
 * their high card as `high + 1` in c0 (so a wheel = 4, six-high = 5, ...),
 * which keeps the wheel correctly ranked below every other straight.
 *
 * Why hand-rolled rather than a library: the Monte Carlo equity engine needs
 * millions of evaluations per second inside a Web Worker. String/object based
 * solvers manage ~1e5/s, and the 2+2 lookup table is a 125 MB download. This
 * costs ~200 lines and no bundle weight. Correctness is pinned by a test that
 * enumerates all C(52,7) hands and checks the category histogram against the
 * published distribution.
 */

import type { Card } from './cards'

export const enum Category {
  HighCard = 0,
  Pair = 1,
  TwoPair = 2,
  Trips = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  Quads = 7,
  StraightFlush = 8,
}

export const CATEGORY_NAMES: readonly string[] = [
  'High Card',
  'Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
]

/**
 * STRAIGHT_TABLE[rankMask13] = (high rank index + 1) of the best straight, or 0.
 * The wheel (A2345) maps to 4 because its high card is the five (index 3).
 */
export const STRAIGHT_TABLE: Uint8Array = buildStraightTable()

function buildStraightTable(): Uint8Array {
  const t = new Uint8Array(1 << 13)
  const ACE = 1 << 12
  for (let m = 0; m < 1 << 13; m++) {
    let best = 0
    for (let high = 12; high >= 4; high--) {
      const need = 0b11111 << (high - 4)
      if ((m & need) === need) {
        best = high + 1
        break
      }
    }
    if (best === 0) {
      const wheel = 0b1111 | ACE // 5,4,3,2 + ace
      if ((m & wheel) === wheel) best = 4 // five-high
    }
    t[m] = best
  }
  return t
}

const hi = (m: number): number => 31 - Math.clz32(m)

/** Pack the top `n` ranks of a mask into the 20-bit kicker field, left aligned. */
function packTop(m: number, n: number): number {
  let out = 0
  for (let i = 0; i < n; i++) {
    if (m === 0) {
      out <<= 4
      continue
    }
    const h = 31 - Math.clz32(m)
    out = (out << 4) | h
    m &= ~(1 << h)
  }
  return out << ((5 - n) * 4)
}

/**
 * Core scorer. Takes the four per-suit 13-bit rank masks plus the
 * "seen at least k times" rank masks.
 */
function score(
  s0: number,
  s1: number,
  s2: number,
  s3: number,
  m1: number,
  m2: number,
  m3: number,
  m4: number,
): number {
  // Flush suit, if any. With 7 cards at most one suit can reach five.
  let fm = 0
  if (popcount(s0) >= 5) fm = s0
  else if (popcount(s1) >= 5) fm = s1
  else if (popcount(s2) >= 5) fm = s2
  else if (popcount(s3) >= 5) fm = s3

  if (fm !== 0) {
    const sf = STRAIGHT_TABLE[fm]!
    if (sf !== 0) return (Category.StraightFlush << 20) | (sf << 16)
  }

  if (m4 !== 0) {
    const q = hi(m4)
    const kick = hi(m1 & ~(1 << q))
    return (Category.Quads << 20) | (q << 16) | (kick << 12)
  }

  const trips = m3 & ~m4
  const pairs = m2 & ~m3

  if (trips !== 0) {
    const topTrip = hi(trips)
    const otherTrip = trips & ~(1 << topTrip)
    let pairRank = -1
    if (pairs !== 0) pairRank = hi(pairs)
    if (otherTrip !== 0) {
      const t2 = hi(otherTrip)
      if (t2 > pairRank) pairRank = t2
    }
    if (pairRank >= 0) {
      return (Category.FullHouse << 20) | (topTrip << 16) | (pairRank << 12)
    }
  }

  if (fm !== 0) return (Category.Flush << 20) | packTop(fm, 5)

  const st = STRAIGHT_TABLE[m1]!
  if (st !== 0) return (Category.Straight << 20) | (st << 16)

  if (trips !== 0) {
    const t = hi(trips)
    return (Category.Trips << 20) | (t << 16) | (packTop(m1 & ~(1 << t), 2) >>> 8)
  }

  if (pairs !== 0) {
    const p1 = hi(pairs)
    const rest = pairs & ~(1 << p1)
    if (rest !== 0) {
      const p2 = hi(rest)
      const kick = hi(m1 & ~(1 << p1) & ~(1 << p2))
      return (Category.TwoPair << 20) | (p1 << 16) | (p2 << 12) | (kick << 8)
    }
    return (Category.Pair << 20) | (p1 << 16) | (packTop(m1 & ~(1 << p1), 3) >>> 4)
  }

  return (Category.HighCard << 20) | packTop(m1, 5)
}

function popcount(x: number): number {
  x = x - ((x >> 1) & 0x55555555)
  x = (x & 0x33333333) + ((x >> 2) & 0x33333333)
  x = (x + (x >> 4)) & 0x0f0f0f0f
  return (x * 0x01010101) >> 24
}

/**
 * Evaluate exactly seven cards. Unrolled and allocation free: this is the hot
 * loop of the equity engine.
 */
export function evaluate7(
  a: Card,
  b: Card,
  c: Card,
  d: Card,
  e: Card,
  f: Card,
  g: Card,
): number {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0
  let m1 = 0, m2 = 0, m3 = 0, m4 = 0
  let r: number

  r = 1 << (a >> 2)
  switch (a & 3) { case 0: s0 |= r; break; case 1: s1 |= r; break; case 2: s2 |= r; break; default: s3 |= r }
  m4 |= m3 & r; m3 |= m2 & r; m2 |= m1 & r; m1 |= r

  r = 1 << (b >> 2)
  switch (b & 3) { case 0: s0 |= r; break; case 1: s1 |= r; break; case 2: s2 |= r; break; default: s3 |= r }
  m4 |= m3 & r; m3 |= m2 & r; m2 |= m1 & r; m1 |= r

  r = 1 << (c >> 2)
  switch (c & 3) { case 0: s0 |= r; break; case 1: s1 |= r; break; case 2: s2 |= r; break; default: s3 |= r }
  m4 |= m3 & r; m3 |= m2 & r; m2 |= m1 & r; m1 |= r

  r = 1 << (d >> 2)
  switch (d & 3) { case 0: s0 |= r; break; case 1: s1 |= r; break; case 2: s2 |= r; break; default: s3 |= r }
  m4 |= m3 & r; m3 |= m2 & r; m2 |= m1 & r; m1 |= r

  r = 1 << (e >> 2)
  switch (e & 3) { case 0: s0 |= r; break; case 1: s1 |= r; break; case 2: s2 |= r; break; default: s3 |= r }
  m4 |= m3 & r; m3 |= m2 & r; m2 |= m1 & r; m1 |= r

  r = 1 << (f >> 2)
  switch (f & 3) { case 0: s0 |= r; break; case 1: s1 |= r; break; case 2: s2 |= r; break; default: s3 |= r }
  m4 |= m3 & r; m3 |= m2 & r; m2 |= m1 & r; m1 |= r

  r = 1 << (g >> 2)
  switch (g & 3) { case 0: s0 |= r; break; case 1: s1 |= r; break; case 2: s2 |= r; break; default: s3 |= r }
  m4 |= m3 & r; m3 |= m2 & r; m2 |= m1 & r; m1 |= r

  return score(s0, s1, s2, s3, m1, m2, m3, m4)
}

/** Evaluate 5, 6 or 7 cards from any array-like. */
export function evaluate(cards: ArrayLike<Card>): number {
  const n = cards.length
  if (n === 7) {
    return evaluate7(cards[0]!, cards[1]!, cards[2]!, cards[3]!, cards[4]!, cards[5]!, cards[6]!)
  }
  if (n < 5 || n > 7) throw new Error(`evaluate expects 5..7 cards, got ${n}`)
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0
  let m1 = 0, m2 = 0, m3 = 0, m4 = 0
  for (let i = 0; i < n; i++) {
    const card = cards[i]!
    const r = 1 << (card >> 2)
    switch (card & 3) {
      case 0: s0 |= r; break
      case 1: s1 |= r; break
      case 2: s2 |= r; break
      default: s3 |= r
    }
    m4 |= m3 & r
    m3 |= m2 & r
    m2 |= m1 & r
    m1 |= r
  }
  return score(s0, s1, s2, s3, m1, m2, m3, m4)
}

export const categoryOf = (score: number): Category => (score >> 20) as Category
export const categoryName = (score: number): string => CATEGORY_NAMES[score >> 20]!

/** Human readable description, e.g. "Full House, kings full of nines". */
export function describeScore(score: number): string {
  const cat = score >> 20
  const c0 = (score >> 16) & 0xf
  const c1 = (score >> 12) & 0xf
  const R = ['deuce', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace']
  const P = ['deuces', 'threes', 'fours', 'fives', 'sixes', 'sevens', 'eights', 'nines', 'tens', 'jacks', 'queens', 'kings', 'aces']
  switch (cat) {
    case Category.StraightFlush:
      return c0 === 13 ? 'Royal Flush' : `Straight Flush, ${R[c0 - 1]} high`
    case Category.Quads:
      return `Four of a Kind, ${P[c0]}`
    case Category.FullHouse:
      return `Full House, ${P[c0]} full of ${P[c1]}`
    case Category.Flush:
      return `Flush, ${R[c0]} high`
    case Category.Straight:
      return `Straight, ${R[c0 - 1]} high`
    case Category.Trips:
      return `Three of a Kind, ${P[c0]}`
    case Category.TwoPair:
      return `Two Pair, ${P[c0]} and ${P[c1]}`
    case Category.Pair:
      return `Pair of ${P[c0]}`
    default:
      return `High Card, ${R[c0]}`
  }
}
