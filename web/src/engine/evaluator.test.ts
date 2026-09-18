import { describe, it, expect } from 'vitest'
import { parseCards, FULL_DECK } from './cards'
import { evaluate, evaluate7, describeScore, categoryOf, Category } from './evaluator'

const ev = (s: string) => evaluate(parseCards(s))
const desc = (s: string) => describeScore(ev(s))

describe('evaluator: category identification', () => {
  const cases: [string, string][] = [
    ['AsKsQsJsTs2h3d', 'Royal Flush'],
    ['9s8s7s6s5s2h3d', 'Straight Flush, nine high'],
    ['As2s3s4s5s9h9d', 'Straight Flush, five high'],
    ['AsAhAdAc2s3h4d', 'Four of a Kind, aces'],
    ['KsKhKd9s9h2c3d', 'Full House, kings full of nines'],
    ['KsKhKd9s9h9c3d', 'Full House, kings full of nines'],
    ['AsQs9s5s3s2h2d', 'Flush, ace high'],
    ['As2h3d4c5s9h8d', 'Straight, five high'],
    ['AsKhQdJcTs2h3d', 'Straight, ace high'],
    ['7s7h7d2c5s9h4d', 'Three of a Kind, sevens'],
    ['7s7h9d9c5s2h4d', 'Two Pair, nines and sevens'],
    ['7s7h9d3c5s2h4d', 'Pair of sevens'],
    ['AsKh9d5c3s2h7d', 'High Card, ace'],
  ]
  for (const [cards, want] of cases) {
    it(`${cards} is ${want}`, () => expect(desc(cards)).toBe(want))
  }
})

describe('evaluator: ordering', () => {
  it('aces up beats aces and queens', () => {
    expect(ev('AsAhKsKh2c3d4h')).toBeGreaterThan(ev('AsAhQsQh2c3d4h'))
  })
  it('ace-high flush beats king-high flush', () => {
    expect(ev('AsKsQsJs9s2h3d')).toBeGreaterThan(ev('KsQsJs9s7s2h3d'))
  })
  it('ace quads beat deuce quads', () => {
    expect(ev('AsAhAdAc2s3h4d')).toBeGreaterThan(ev('2s2h2d2c3s4h5d'))
  })
  it('six-high straight beats the wheel', () => {
    expect(ev('5s4h3d2c6s9h8d')).toBeGreaterThan(ev('As2h3d4c5s9h8d'))
  })
  it('the wheel beats trips', () => {
    expect(ev('As2h3d4c5s9h8d')).toBeGreaterThan(ev('7s7h7d2c5s9h4d'))
  })
  it('flush beats a straight', () => {
    expect(ev('AsQs9s5s3s2h2d')).toBeGreaterThan(ev('AsKhQdJcTs2h3d'))
  })
  it('categories are strictly ordered', () => {
    const byCat: Record<number, string> = {
      [Category.HighCard]: 'AsKh9d5c3s2h7d',
      [Category.Pair]: '7s7h9d3c5s2h4d',
      [Category.TwoPair]: '7s7h9d9c5s2h4d',
      [Category.Trips]: '7s7h7d2c5s9h4d',
      [Category.Straight]: 'AsKhQdJcTs2h3d',
      [Category.Flush]: 'AsQs9s5s3s2h2d',
      [Category.FullHouse]: 'KsKhKd9s9h2c3d',
      [Category.Quads]: 'AsAhAdAc2s3h4d',
      [Category.StraightFlush]: '9s8s7s6s5s2h3d',
    }
    for (let c = 0; c <= 8; c++) {
      expect(categoryOf(ev(byCat[c]!))).toBe(c)
    }
    for (let c = 1; c <= 8; c++) {
      expect(ev(byCat[c]!)).toBeGreaterThan(ev(byCat[c - 1]!))
    }
  })
  it('kicker matters on identical pairs', () => {
    expect(ev('7s7hAd3c5s2h4d')).toBeGreaterThan(ev('7s7hKd3c5s2h4d'))
  })
  it('best five of seven are used', () => {
    // Two pair plus a third pair: the two highest pairs count.
    expect(desc('2s2h7d7c9s9hKd')).toBe('Two Pair, nines and sevens')
  })
})

describe('evaluate7 matches evaluate()', () => {
  it('agrees on 50k random hands', () => {
    let seed = 12345
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
    const deck = [...FULL_DECK]
    for (let n = 0; n < 50_000; n++) {
      for (let i = 51; i > 44; i--) {
        const j = (rand() * (i + 1)) | 0
        ;[deck[i], deck[j]] = [deck[j]!, deck[i]!]
      }
      const h = deck.slice(45, 52)
      expect(evaluate7(h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!)).toBe(evaluate(h))
    }
  })
})

// The published 7-card category distribution over all C(52,7) = 133,784,560 hands.
// This is the definitive correctness test; it takes ~1-2 minutes.
const SEVEN_CARD_DISTRIBUTION: Record<number, number> = {
  [Category.HighCard]: 23_294_460,
  [Category.Pair]: 58_627_800,
  [Category.TwoPair]: 31_433_400,
  [Category.Trips]: 6_461_620,
  [Category.Straight]: 6_180_020,
  [Category.Flush]: 4_047_644,
  [Category.FullHouse]: 3_473_184,
  [Category.Quads]: 224_848,
  [Category.StraightFlush]: 41_584,
}

describe.skipIf(!process.env.SLOW)('exhaustive 7-card distribution', () => {
  it('matches the published histogram over all 133,784,560 hands', () => {
    const counts = new Float64Array(9)
    for (let a = 0; a < 46; a++)
      for (let b = a + 1; b < 47; b++)
        for (let c = b + 1; c < 48; c++)
          for (let d = c + 1; d < 49; d++)
            for (let e = d + 1; e < 50; e++)
              for (let f = e + 1; f < 51; f++)
                for (let g = f + 1; g < 52; g++)
                  counts[evaluate7(a, b, c, d, e, f, g) >> 20]!++
    let total = 0
    for (let cat = 0; cat <= 8; cat++) {
      expect(counts[cat]).toBe(SEVEN_CARD_DISTRIBUTION[cat])
      total += counts[cat]!
    }
    expect(total).toBe(133_784_560)
  }, 900_000)
})
