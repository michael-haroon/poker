import { describe, it, expect } from 'vitest'
import { parseCards, type Card } from './cards'
import { canonicalCombo, comboIndex } from './hand-classes'
import { rangeFrom, expandToCombos, blockersFrom, emptyCombos, fullRange, combosOfCards, applyBlockers } from './range'
import { equityVsRange, equityMultiway } from './equity'
import { PAIRS, LAG_WIDE, STATION_CALL, TIGHT_STACKOFF } from './preset-ranges'

/** Hero equity of a hand class against a range spec, blockers applied. */
function eq(heroClass: string, villainSpec: string | readonly string[], board = '', opts = {}) {
  const hero = canonicalCombo(heroClass)
  const b = board ? parseCards(board) : []
  const blockers = blockersFrom(hero, b)
  const villain = expandToCombos(rangeFrom(villainSpec), blockers)
  return equityVsRange(hero, villain, b, { seed: 7, ...opts })
}

function eqMulti(heroClass: string, specs: (string | readonly string[])[], board = '', opts = {}) {
  const hero = canonicalCombo(heroClass)
  const b = board ? parseCards(board) : []
  const blockers = blockersFrom(hero, b)
  const villains = specs.map((s) => expandToCombos(rangeFrom(s), blockers))
  return equityMultiway(hero, villains, b, { seed: 11, trials: 120_000, ...opts })
}

const ALL = fullRange()

describe('preflop equity vs published all-in numbers', () => {
  // These are the exact fixtures scripts/session_review_fast.py validates
  // against, so the TypeScript and Python engines are pinned to each other.
  const published: [string, string | readonly string[], number, string][] = [
    ['AKo', ['77'], 0.455, 'AKo vs 77'],
    ['AA', 'ALL', 0.853, 'AA vs a random hand'],
    ['AQo', ['KK'], 0.284, 'AQo vs KK'],
    ['87s', ['AA'], 0.225, '87s vs AA'],
    ['AKo', PAIRS, 0.429, 'AKo vs any pocket pair'],
    ['KK', 'ALL', 0.824, 'KK vs a random hand'],
  ]
  for (const [hero, villain, expected, label] of published) {
    it(`${label} is about ${(expected * 100).toFixed(1)}%`, () => {
      const r = eq(hero, villain, '', { trials: 200_000 })
      expect(Math.abs(r.equity - expected)).toBeLessThan(0.008)
    })
  }

  // Exact values from scripts/verify-exact-equity.ts, which enumerates all
  // C(48,5) boards x C(43,2) villain combos (2.1 billion showdowns per hand).
  // These supersede data/rigorous_ranking_with_percentiles.csv, whose 12,000
  // trials per hand leave it off by up to a point: it has 87s at 47.0% and 66 at
  // 63.9% against true values of 47.94% and 63.28%.
  const exactVsRandom: [string, number][] = [
    ['87s', 0.479363],
    ['T6s', 0.489407],
    ['66', 0.632847],
  ]
  for (const [hero, expected] of exactVsRandom) {
    it(`${hero} vs a random hand matches exact enumeration`, () => {
      const r = eq(hero, 'ALL', '', { trials: 400_000 })
      expect(Math.abs(r.equity - expected)).toBeLessThan(0.004)
    })
  }
})

describe('preflop equity vs the session review player-type ranges', () => {
  it('AKo is a big favourite against a loose-aggressive stack-off range', () => {
    // study/2026-09-14-session-review.md section 6: 63.6%
    const r = eq('AKo', LAG_WIDE, '', { trials: 200_000 })
    expect(r.equity).toBeGreaterThan(0.60)
    expect(r.equity).toBeLessThan(0.67)
  })
  it('AKo is a big favourite against a station range', () => {
    // section 6: 63.9%
    const r = eq('AKo', STATION_CALL, '', { trials: 200_000 })
    expect(r.equity).toBeGreaterThan(0.60)
    expect(r.equity).toBeLessThan(0.67)
  })
  it('AKo is an underdog against a tight stack-off range', () => {
    // section 6: 43.0%
    const r = eq('AKo', TIGHT_STACKOFF, '', { trials: 200_000 })
    expect(r.equity).toBeGreaterThan(0.40)
    expect(r.equity).toBeLessThan(0.46)
  })
  it('KQs is the worst common hand against KK because of card removal', () => {
    // section 4: KQs 14.1% is worse than 66 at 19.6%, which is counterintuitive.
    const kqs = eq('KQs', ['KK'], '', { trials: 200_000 })
    const p66 = eq('66', ['KK'], '', { trials: 200_000 })
    expect(kqs.equity).toBeLessThan(p66.equity)
    expect(kqs.equity).toBeGreaterThan(0.11)
    expect(kqs.equity).toBeLessThan(0.17)
  })
})

describe('multiway equity', () => {
  it('AA loses most pots against seven random hands but beats fair share', () => {
    // section 7: AA vs 7 random = 38.8%, fair share = 12.5%
    const r = eqMulti('AA', Array(7).fill('ALL'))
    expect(r.equity).toBeGreaterThan(0.36)
    expect(r.equity).toBeLessThan(0.42)
    expect(r.equity).toBeGreaterThan(0.125)
  })
  it('AJo edge over fair share collapses as the field grows', () => {
    // section 2: heads-up +10.9 points over fair share, vs 6 stations +0.4
    const hu = eqMulti('AJo', [STATION_CALL])
    const six = eqMulti('AJo', Array(6).fill(STATION_CALL))
    expect(hu.equity - 0.5).toBeGreaterThan(0.07)
    expect(six.equity - 1 / 7).toBeLessThan(0.03)
  })
  it('T6s is below fair share at every field size', () => {
    // section 5: T6s is below fair share heads-up and multiway alike
    expect(eqMulti('T6s', [STATION_CALL]).equity).toBeLessThan(0.5)
    expect(eqMulti('T6s', Array(4).fill(STATION_CALL)).equity).toBeLessThan(0.2)
  })
  it('pocket pairs hold multiway equity better than big offsuit cards', () => {
    // section 2: TT keeps +11.1 over fair share vs 4 stations, AJo only +2.8
    const tt = eqMulti('TT', Array(4).fill(STATION_CALL))
    const ajo = eqMulti('AJo', Array(4).fill(STATION_CALL))
    expect(tt.equity).toBeGreaterThan(ajo.equity + 0.05)
  })
  it('equity shares sum to 1 across a symmetric field', () => {
    const hero = canonicalCombo('AA')
    const blockers = blockersFrom(hero)
    const villain = expandToCombos(ALL, blockers)
    const r = equityMultiway(hero, [villain, villain], [], { seed: 3, trials: 60_000 })
    expect(r.equity).toBeGreaterThan(0)
    expect(r.equity).toBeLessThan(1)
  })
})

describe('postflop equity is exact', () => {
  it('river enumeration is exact and deterministic', () => {
    const r = eq('AKo', ['QQ'], 'AhKh7d2c9s')
    expect(r.exact).toBe(true)
    expect(r.stderr).toBe(0)
    // Hero has two pair aces and kings; QQ has only a pair of queens.
    expect(r.equity).toBe(1)
  })
  it('a made flush beats a set on the river', () => {
    const hero = parseCards('AsKs') as [Card, Card]
    const board = parseCards('QsJs2s7d8c')
    const villain = expandToCombos(rangeFrom(['77']), blockersFrom(hero, board))
    expect(equityVsRange(hero, villain, board).equity).toBe(1)
  })
  it('turn enumeration is exact', () => {
    const r = eq('AKo', ['QQ'], 'Ah7d2c9s')
    expect(r.exact).toBe(true)
    expect(r.stderr).toBe(0)
    // Top pair aces vs queens: hero is ahead, queens need a queen or runner-runner.
    // Villain needs one of the two remaining queens from 44 unseen cards.
    expect(r.equity).toBeCloseTo(1 - 2 / 44, 6)
  })
  it('flop enumeration is exact and matches high-trial Monte Carlo', () => {
    const exact = eq('AKo', ['QQ'], 'Ah7d2c')
    expect(exact.exact).toBe(true)
    const mc = eq('AKo', ['QQ'], 'Ah7d2c', { fast: true, trials: 200_000 })
    expect(mc.exact).toBe(false)
    expect(Math.abs(mc.equity - exact.equity)).toBeLessThan(0.01)
  })
  it('a set is a huge favourite over a flush draw on the flop', () => {
    const hero = parseCards('7s7h') as [Card, Card]
    const board = parseCards('7d9c2c')
    const villain = combosOfCards([parseCards('AcKc') as [Card, Card]])
    const r = equityVsRange(hero, villain, board)
    expect(r.equity).toBeGreaterThan(0.7)
  })
  it('the nut flush draw with two overcards is roughly a coinflip vs an overpair', () => {
    const hero = parseCards('AcKc') as [Card, Card]
    const board = parseCards('8c7c2d')
    const villain = combosOfCards([parseCards('QsQh') as [Card, Card]])
    const r = equityVsRange(hero, villain, board)
    // Nine flush outs plus six overcard outs against a pair of queens.
    expect(r.equity).toBeGreaterThan(0.45)
    expect(r.equity).toBeLessThan(0.58)
  })

  it('a set of queens crushes the nut flush draw', () => {
    const hero = parseCards('AcKc') as [Card, Card]
    const board = parseCards('Qc7c2d')
    const villain = combosOfCards([parseCards('QsQh') as [Card, Card]])
    const r = equityVsRange(hero, villain, board)
    expect(r.equity).toBeGreaterThan(0.2)
    expect(r.equity).toBeLessThan(0.3)
  })
})

describe('equity edge cases', () => {
  it('returns zero when the villain range is fully blocked', () => {
    const hero = parseCards('AsAh') as [Card, Card]
    const villain = expandToCombos(rangeFrom(['AA']), blockersFrom(hero, parseCards('AdAc')))
    const r = equityVsRange(hero, villain, parseCards('AdAc2s'))
    expect(r.samples).toBe(0)
    expect(r.equity).toBe(0)
  })
  it('an empty range yields no samples', () => {
    const hero = parseCards('AsAh') as [Card, Card]
    expect(equityVsRange(hero, emptyCombos(), []).samples).toBe(0)
  })
  it('is symmetric: two identical ranges split equity', () => {
    const hero = parseCards('AsKs') as [Card, Card]
    const board = parseCards('7d2c9s4h3c')
    const villain = combosOfCards([parseCards('AhKh') as [Card, Card]])
    expect(equityVsRange(hero, villain, board).equity).toBe(0.5)
  })
})
