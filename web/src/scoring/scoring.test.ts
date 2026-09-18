import { describe, it, expect } from 'vitest'
import { parseCards, type Card } from '../engine/cards'
import { classIndexOf, comboIndex } from '../engine/hand-classes'
import { blockersFrom, expandToCombos, rangeFrom, combosOfCards, emptyCombos } from '../engine/range'
import { createHand, applyActions, applyAction } from '../engine/state/hand'
import { call, fold, raise, check, type Action, type TableConfig } from '../engine/state/types'
import { makeProfile } from '../bots/jitter'
import { RangeTracker } from '../bots/range-tracker'
import { buildNode } from '../bots/node'
import { scoreDecision, riverBetVsCheck, type VillainModel } from './action-ev'
import { scoreRange } from './range-accuracy'
import { scoreTypeId, summariseTypeId, type SeatTagHistory } from './type-id'
import { scoreGearShifts, type ShiftFlag } from './gear-shift'
import { gradeFor } from './grades'
import type { ModeTransition } from '../bots/modes'

const CONFIG: TableConfig = { seats: 9, sb: 1, bb: 2, minBuyIn: 40, maxBuyIn: 500 }

describe('the river betting rule from the session review', () => {
  // Section 3 derives EV(bet) - EV(check) = f*P*(1-w_f) + c*B*(2*w_c - 1) and
  // works one example: pot $60, bet $30, called 70% of the time, best hand 70% of
  // the time when called gives $55.80 against $47.40.
  it('reproduces the worked example exactly', () => {
    const r = riverBetVsCheck({ pot: 60, bet: 30, foldFreq: 0.3, winGivenCall: 0.7, winGivenFold: 1 })
    expect(r.evBet).toBeCloseTo(55.8, 6)
    expect(r.evCheck).toBeCloseTo(47.4, 6)
    expect(r.difference).toBeCloseTo(55.8 - 47.4, 6)
  })

  it('betting beats checking whenever you beat over half the calling range', () => {
    for (const wc of [0.51, 0.6, 0.8, 0.95]) {
      for (const f of [0, 0.2, 0.5, 0.8]) {
        for (const B of [5, 30, 200]) {
          const r = riverBetVsCheck({ pot: 60, bet: B, foldFreq: f, winGivenCall: wc, winGivenFold: 1 })
          expect(r.difference, `wc=${wc} f=${f} B=${B}`).toBeGreaterThan(0)
        }
      }
    }
  })

  it('the gain grows with bet size when you are well ahead of the calling range', () => {
    const small = riverBetVsCheck({ pot: 60, bet: 10, foldFreq: 0.3, winGivenCall: 0.8, winGivenFold: 1 })
    const big = riverBetVsCheck({ pot: 60, bet: 60, foldFreq: 0.3, winGivenCall: 0.8, winGivenFold: 1 })
    expect(big.difference).toBeGreaterThan(small.difference)
  })
})

describe('action EV against a known villain range', () => {
  /** A heads-up river spot: hero and one villain, with a range we control. */
  function riverSpot(
    heroHand: string,
    villainSpec: string,
    board: string,
    opts: { villainBets?: number } = {},
  ) {
    const stacks = [300, 300, 0, 0, 0, 0, 0, 0, 0]
    const heroCards = parseCards(heroHand) as [Card, Card]
    const villainCards = parseCards('2c3c') as [Card, Card]
    const b = parseCards(board)
    const deck = [...heroCards, ...villainCards, ...b]
    const rest = Array.from({ length: 52 }, (_, i) => i).filter((c) => !deck.includes(c))
    let { state } = createHand({
      handId: 'ev', seed: 1, config: CONFIG,
      seats: Array.from({ length: 9 }, (_, i) => ({ playerId: `p${i}`, stack: stacks[i]!, isHero: i === 0 })),
      buttonSeat: 0, revealAll: true, deck: [...deck, ...rest],
    })
    // Heads up: seat 0 is the button/small blind and acts first preflop.
    state = applyActions(state, [call(), check()]).state
    while (state.board.length < b.length && state.street !== 'complete') {
      state = applyActions(state, [check(), check()]).state
    }
    // Heads up the big blind acts first postflop, so the villain is to act when we
    // arrive on the river. Either let them bet, or let them check to hero.
    if (state.actingSeat === 1) {
      state = applyAction(state, opts.villainBets ? raise(opts.villainBets) : check()).state
    }
    if (state.actingSeat !== 0) throw new Error(`expected hero to act, got seat ${state.actingSeat}`)
    const profile = makeProfile('LP', 5, { spread: 0 })
    const villain: VillainModel = {
      seatIndex: 1,
      profile,
      mode: 'steady',
      range: expandToCombos(rangeFrom(villainSpec), blockersFrom(heroCards, b)),
    }
    return { state, villain, heroCards, board: b }
  }

  it('prefers betting the nuts to checking it', () => {
    const { state, villain } = riverSpot('AsAd', 'KK, QQ, JJ, TT', 'Ah7d2c9s4h')
    const scored = scoreDecision(state, [villain], null, { trials: 4000 })
    expect(scored.best.action.type).toBe('bet')
    const check = scored.actions.find((a) => a.action.type === 'check')!
    expect(scored.best.ev).toBeGreaterThan(check.ev)
  })

  it('prefers folding to calling when hopelessly behind', () => {
    // Hero has a busted hand facing a bet from a range that has him crushed.
    const { state, villain } = riverSpot('7h8h', 'AA, KK, QQ', 'Ah7d2c9s4c', { villainBets: 100 })
    const scored = scoreDecision(state, [villain], { type: 'call' }, { trials: 4000 })
    expect(scored.best.action.type).toBe('fold')
    expect(scored.evLossDollars).toBeGreaterThan(0)
    expect(['mistake', 'blunder']).toContain(scored.grade)
  })

  it('grades the chosen action and reports the loss in big blinds', () => {
    const { state, villain } = riverSpot('AsAd', 'KK, QQ, JJ, TT', 'Ah7d2c9s4h')
    const scored = scoreDecision(state, [villain], { type: 'check' }, { trials: 4000 })
    expect(scored.chosen!.action.type).toBe('check')
    expect(scored.evLossBb).toBeCloseTo(scored.evLossDollars / 2, 6)
    expect(scored.grade).toBe(gradeFor(scored.evLossBb))
  })

  it('every option is priced and folding is the zero point', () => {
    const { state, villain } = riverSpot('AsAd', 'KK, QQ', 'Ah7d2c9s4h')
    const scored = scoreDecision(state, [villain], null, { trials: 4000 })
    const foldOption = scored.actions.find((a) => a.action.type === 'fold')
    if (foldOption) expect(foldOption.ev).toBe(0)
    for (const a of scored.actions) expect(Number.isFinite(a.ev)).toBe(true)
  })

  it('a station is bet into more profitably than a rock, with the same cards', () => {
    // The core claim of the whole app: the right play depends on who you face.
    const build = (archetype: 'LP' | 'TP') => {
      const { state, villain } = riverSpot('Ks2d', 'AA, QQ, JJ, TT, 99, 88', 'Kh7d2c9s4h')
      const profile = makeProfile(archetype, 9, { spread: 0 })
      const scored = scoreDecision(state, [{ ...villain, profile }], null, { trials: 4000 })
      const bets = scored.actions.filter((a) => a.action.type === 'bet')
      return { scored, bestBet: bets.length ? Math.max(...bets.map((b) => b.ev)) : -Infinity }
    }
    const station = build('LP')
    const rock = build('TP')
    // A station calls with worse, so value betting top pair earns more.
    expect(station.bestBet).toBeGreaterThan(rock.bestBet)
  })
})

describe('range accuracy', () => {
  const blockers = blockersFrom(parseCards('AsKd'))

  it('scores a perfect read as 1', () => {
    const truth = expandToCombos(rangeFrom('QQ, JJ, TT'), blockers)
    const a = scoreRange(rangeFrom('QQ, JJ, TT'), truth, blockers)
    expect(a.f1).toBeCloseTo(1, 6)
    expect(a.precision).toBeCloseTo(1, 6)
    expect(a.recall).toBeCloseTo(1, 6)
    expect(a.widthErrorCombos).toBeCloseTo(0, 6)
  })

  it('scores a disjoint read as 0', () => {
    const truth = expandToCombos(rangeFrom('QQ, JJ'), blockers)
    const a = scoreRange(rangeFrom('72o, 83o'), truth, blockers)
    expect(a.f1).toBe(0)
  })

  it('is combo weighted, not class weighted', () => {
    // One offsuit class is 12 combos; one pair class is 6. Missing the offsuit
    // class must cost twice as much as missing the pair.
    const truth = expandToCombos(rangeFrom('AKo, QQ'), blockers)
    const missPair = scoreRange(rangeFrom('AKo'), truth, blockers)
    const missOffsuit = scoreRange(rangeFrom('QQ'), truth, blockers)
    expect(missOffsuit.falseNegative).toBeGreaterThan(missPair.falseNegative)
  })

  it('accounts for blockers: hero holding a king shrinks KK', () => {
    const b = blockersFrom(parseCards('KsQd'))
    const truth = expandToCombos(rangeFrom('KK'), b)
    const a = scoreRange(rangeFrom('KK'), truth, b)
    expect(a.trueCombos).toBe(3)
    expect(a.f1).toBeCloseTo(1, 6)
  })

  it('says which way the read was wrong', () => {
    const truth = expandToCombos(rangeFrom('QQ, JJ, TT'), blockers)
    const tooWide = scoreRange(rangeFrom('22+, A2s+'), truth, blockers)
    expect(tooWide.direction).toMatch(/too wide/)
    expect(tooWide.widthErrorCombos).toBeGreaterThan(0)

    const tooTight = scoreRange(rangeFrom('QQ'), truth, blockers)
    expect(tooTight.direction).toMatch(/too tight/)
    expect(tooTight.widthErrorCombos).toBeLessThan(0)
  })

  it('names the family of hands that was missed', () => {
    const truth = expandToCombos(rangeFrom('AA, KK, 22, 33, 44, 55'), blockers)
    const a = scoreRange(rangeFrom('AA, KK'), truth, blockers)
    expect(a.missedGroups.join(' ')).toMatch(/small pairs/)
  })

  it('reports what the misread would cost in equity', () => {
    const heroCards = parseCards('AsKd') as [Card, Card]
    const truth = expandToCombos(rangeFrom('AA, KK, QQ'), blockers)
    // Believing they are wide when they are strong overestimates hero's equity.
    const a = scoreRange(rangeFrom('22+, A2s+, K2s+'), truth, blockers, { heroCards, board: [] })
    expect(a.equityErrorPoints).not.toBeNull()
    expect(a.equityErrorPoints!).toBeGreaterThan(3)
  })

  it('handles an empty user range without dividing by zero', () => {
    const truth = expandToCombos(rangeFrom('AA'), blockers)
    const a = scoreRange(rangeFrom([]), truth, blockers)
    expect(a.f1).toBe(0)
    expect(Number.isFinite(a.precision)).toBe(true)
  })
})

describe('type identification', () => {
  it('rewards an early stable read', () => {
    const h: SeatTagHistory = {
      seatIndex: 3,
      truth: 'LP',
      tags: [
        { hand: 4, archetype: 'LP', confidence: 0.4 },
        { hand: 9, archetype: 'LP', confidence: 0.7 },
        { hand: 20, archetype: 'LP', confidence: 0.95 },
      ],
    }
    const s = scoreTypeId(h, 30)
    expect(s.correct).toBe(true)
    expect(s.handsToFirstCorrect).toBe(4)
    expect(s.handsToStableCorrect).toBe(4)
    expect(s.revisions).toBe(0)
    expect(s.brier!).toBeLessThan(0.2)
  })

  it('penalises flip-flopping onto the right answer late', () => {
    const h: SeatTagHistory = {
      seatIndex: 3,
      truth: 'LAG',
      tags: [
        { hand: 3, archetype: 'LAG', confidence: 0.5 },
        { hand: 8, archetype: 'MANIAC', confidence: 0.7 },
        { hand: 25, archetype: 'LAG', confidence: 0.9 },
      ],
    }
    const s = scoreTypeId(h, 30)
    expect(s.correct).toBe(true)
    expect(s.handsToFirstCorrect).toBe(3)
    expect(s.handsToStableCorrect).toBe(25) // only stable from hand 25
    expect(s.revisions).toBe(2)
  })

  it('punishes loud wrong answers more than quiet ones', () => {
    const loud = scoreTypeId({ seatIndex: 1, truth: 'TP', tags: [{ hand: 1, archetype: 'LAG', confidence: 0.95 }] }, 10)
    const quiet = scoreTypeId({ seatIndex: 1, truth: 'TP', tags: [{ hand: 1, archetype: 'LAG', confidence: 0.4 }] }, 10)
    expect(loud.brier!).toBeGreaterThan(quiet.brier!)
  })

  it('does not score an untagged seat as wrong', () => {
    const s = scoreTypeId({ seatIndex: 1, truth: 'TP', tags: [] }, 10)
    expect(s.finalTag).toBeNull()
    expect(s.brier).toBeNull()
  })

  it('names the commonest confusion with actionable advice', () => {
    const scores = [
      scoreTypeId({ seatIndex: 1, truth: 'LAG', tags: [{ hand: 5, archetype: 'MANIAC', confidence: 0.8 }] }, 20),
      scoreTypeId({ seatIndex: 2, truth: 'LAG', tags: [{ hand: 5, archetype: 'MANIAC', confidence: 0.8 }] }, 20),
      scoreTypeId({ seatIndex: 3, truth: 'TP', tags: [{ hand: 5, archetype: 'TP', confidence: 0.8 }] }, 20),
    ]
    const summary = summariseTypeId(scores)
    expect(summary.accuracy).toBeCloseTo(1 / 3, 6)
    expect(summary.commonestConfusion).toMatch(/ever fold/)
  })
})

describe('gear-shift detection', () => {
  const transition = (hand: number, to: 'tilted' | 'tightened'): ModeTransition => ({
    hand, from: 'steady', to, trigger: 'test',
  })

  it('counts a flag in the window as a hit and reports latency', () => {
    const flags: ShiftFlag[] = [{ seatIndex: 3, hand: 24, axis: 'looser' }]
    const s = scoreGearShifts([{ seatIndex: 3, transitions: [transition(20, 'tilted')] }], flags)
    expect(s.hits).toBe(1)
    expect(s.misses).toBe(0)
    expect(s.falsePositives).toBe(0)
    expect(s.meanLatency).toBe(4)
    expect(s.recall).toBe(1)
  })

  it('rejects a flag in the wrong direction', () => {
    const flags: ShiftFlag[] = [{ seatIndex: 3, hand: 24, axis: 'tighter' }]
    const s = scoreGearShifts([{ seatIndex: 3, transitions: [transition(20, 'tilted')] }], flags)
    expect(s.hits).toBe(0)
    expect(s.misses).toBe(1)
    expect(s.falsePositives).toBe(1)
  })

  it('rejects a flag on the wrong seat', () => {
    const flags: ShiftFlag[] = [{ seatIndex: 4, hand: 24, axis: 'looser' }]
    const s = scoreGearShifts([{ seatIndex: 3, transitions: [transition(20, 'tilted')] }], flags)
    expect(s.hits).toBe(0)
    expect(s.falsePositives).toBe(1)
  })

  it('rejects a flag outside the window', () => {
    const late: ShiftFlag[] = [{ seatIndex: 3, hand: 60, axis: 'looser' }]
    const early: ShiftFlag[] = [{ seatIndex: 3, hand: 5, axis: 'looser' }]
    for (const flags of [late, early]) {
      const s = scoreGearShifts([{ seatIndex: 3, transitions: [transition(20, 'tilted')] }], flags)
      expect(s.hits).toBe(0)
      expect(s.falsePositives).toBe(1)
    }
  })

  it('penalises crying tilt every ten hands', () => {
    const spam: ShiftFlag[] = Array.from({ length: 10 }, (_, i) => ({ seatIndex: 3, hand: i * 10, axis: 'looser' as const }))
    const s = scoreGearShifts([{ seatIndex: 3, transitions: [transition(20, 'tilted')] }], spam)
    expect(s.hits).toBe(1)
    expect(s.falsePositives).toBe(9)
    expect(s.precision).toBeCloseTo(0.1, 6)
    expect(s.score).toBe(0) // hits minus half the false positives, floored at 0
  })

  it('ignores reversions to steady', () => {
    const s = scoreGearShifts(
      [{ seatIndex: 3, transitions: [{ hand: 30, from: 'tilted', to: 'steady', trigger: 'over it' }] }],
      [],
    )
    expect(s.hits).toBe(0)
    expect(s.misses).toBe(0)
  })

  it('a perfect detector scores 1 with zero latency', () => {
    const transitions = [transition(10, 'tilted'), transition(40, 'tightened')]
    const flags: ShiftFlag[] = [
      { seatIndex: 3, hand: 10, axis: 'looser' },
      { seatIndex: 3, hand: 40, axis: 'tighter' },
    ]
    const s = scoreGearShifts([{ seatIndex: 3, transitions }], flags)
    expect(s.hits).toBe(2)
    expect(s.score).toBe(1)
    expect(s.meanLatency).toBe(0)
  })
})
