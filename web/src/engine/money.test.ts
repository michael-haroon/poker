import { describe, it, expect } from 'vitest'
import { requiredEquity, potOdds, presetTo, roundToChips, isolationSize } from './money'

describe('the price of a call', () => {
  // Section 4 of study/2026-09-14-session-review.md gives the table to memorise.
  // Those figures are quoted against a pot that EXCLUDES the bet, so each case
  // here converts to the pot-including-bet convention the engine uses.
  const playbook: [string, number, number, number][] = [
    ['a quarter pot', 100, 25, 0.167],
    ['a third pot', 100, 100 / 3, 0.2],
    ['half pot', 100, 50, 0.25],
    ['two thirds pot', 100, 200 / 3, 0.286],
    ['three quarters pot', 100, 75, 0.3],
    ['a pot-sized bet', 100, 100, 0.333],
    ['one and a half pot', 100, 150, 0.375],
    ['two times pot', 100, 200, 0.4],
  ]
  for (const [label, potBefore, bet, expected] of playbook) {
    it(`facing ${label} you need ${(expected * 100).toFixed(1)}%`, () => {
      expect(requiredEquity(potBefore + bet, bet)).toBeCloseTo(expected, 3)
    })
  }

  it('reads the pot as including the bet you are facing', () => {
    // $19 in the middle, $16 of which is the raise you are facing.
    expect(requiredEquity(19, 16)).toBeCloseTo(16 / 35, 6)
    expect(requiredEquity(19, 16)).toBeGreaterThan(0.45)
  })

  it('agrees with the odds it quotes', () => {
    for (const [pot, toCall] of [[19, 16], [100, 50], [60, 30], [250, 75]] as const) {
      const odds = potOdds(pot, toCall)
      expect(requiredEquity(pot, toCall)).toBeCloseTo(1 / (1 + odds), 9)
    }
  })

  it('needs nothing when checking is free', () => {
    expect(requiredEquity(100, 0)).toBe(0)
    expect(potOdds(100, 0)).toBe(Infinity)
  })

  it('needs more as the bet grows', () => {
    let previous = 0
    for (const bet of [5, 20, 50, 120, 400]) {
      const r = requiredEquity(100 + bet, bet)
      expect(r).toBeGreaterThan(previous)
      previous = r
    }
  })
})

describe('live sizing conventions', () => {
  it('rounds to chips people actually have', () => {
    expect(roundToChips(12.4)).toBe(12)
    expect(roundToChips(37)).toBe(35)
    expect(roundToChips(122)).toBe(120)
    expect(roundToChips(612)).toBe(600)
  })

  it('isolates for 5bb plus 2bb per limper, rounded up', () => {
    // The playbook's bands at $1/$2: one limper $12-15, two $18-22, three or
    // more $25-30. Rounding up is what puts three limpers in its band.
    expect(isolationSize(2, 1)).toBe(14)
    expect(isolationSize(2, 2)).toBe(18)
    expect(isolationSize(2, 3)).toBe(25)
    expect(isolationSize(2, 4)).toBe(30)
    // At $1/$3 the formula gives $21, which is not an amount anyone announces;
    // rounding up lands on $25, which is the aggressive end of the band and the
    // side the playbook says to err on against someone who calls anyway.
    expect(isolationSize(3, 1)).toBe(25)
  })

  it('sizes a bet as a fraction of the pot after calling', () => {
    // No bet outstanding: half pot of $60 is $30.
    expect(presetTo('1/2', { pot: 60, currentBet: 0, committed: 0, stack: 500 })).toBe(30)
    // Facing $20 into a $60 pot: calling makes it $80, so half pot raises to $60.
    expect(presetTo('1/2', { pot: 60, currentBet: 20, committed: 0, stack: 500 })).toBe(60)
  })

  it('never sizes beyond the stack', () => {
    expect(presetTo('pot', { pot: 600, currentBet: 0, committed: 0, stack: 90 })).toBe(90)
    expect(presetTo('allin', { pot: 10, currentBet: 0, committed: 5, stack: 90 })).toBe(95)
  })
})
