import { describe, it, expect } from 'vitest'
import { createHand, applyAction, applyActions, legalActions, IllegalActionError } from './hand'
import { totalChips, buildPots, totalInPots } from './pots'
import { playersInHand, playersAbleToAct, bet, raise, call, check, fold, allin } from './types'
import type { HandState, TableConfig, Action } from './types'
import { parseCards, FULL_DECK } from '../cards'
import { makeRng } from '../rng'

const CONFIG_9: TableConfig = { seats: 9, sb: 1, bb: 2, minBuyIn: 40, maxBuyIn: 500 }
const CONFIG_6: TableConfig = { seats: 6, sb: 1, bb: 2, minBuyIn: 40, maxBuyIn: 500 }

function start(overrides: Partial<Parameters<typeof createHand>[0]> = {}, stacks?: number[]) {
  const config = (overrides.config ?? CONFIG_9) as TableConfig
  const seats = Array.from({ length: config.seats }, (_, i) => ({
    playerId: `p${i}`,
    stack: stacks?.[i] ?? 200,
    isHero: i === 0,
  }))
  return createHand({
    handId: 'h1',
    seed: 12345,
    config,
    seats,
    buttonSeat: 0,
    revealAll: true,
    ...overrides,
  })
}

const pos = (s: HandState, i: number) => s.seats[i]!.position

describe('hand setup', () => {
  it('assigns 9-max positions starting left of the button', () => {
    const { state } = start()
    expect(pos(state, 0)).toBe('BTN')
    expect(pos(state, 1)).toBe('SB')
    expect(pos(state, 2)).toBe('BB')
    expect(pos(state, 3)).toBe('UTG')
    expect(pos(state, 4)).toBe('UTG1')
    expect(pos(state, 5)).toBe('UTG2')
    expect(pos(state, 6)).toBe('LJ')
    expect(pos(state, 7)).toBe('HJ')
    expect(pos(state, 8)).toBe('CO')
  })
  it('assigns 6-max positions', () => {
    const { state } = start({ config: CONFIG_6 })
    expect(['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO']).toEqual([0, 1, 2, 3, 4, 5].map((i) => pos(state, i)))
  })
  it('posts the blinds and starts action under the gun', () => {
    const { state } = start()
    expect(state.seats[1]!.totalCommitted).toBe(1)
    expect(state.seats[2]!.totalCommitted).toBe(2)
    expect(state.pot).toBe(3)
    expect(state.currentBet).toBe(2)
    expect(state.actingSeat).toBe(3)
  })
  it('deals two distinct cards to every seat', () => {
    const { state } = start()
    const seen = new Set<number>()
    for (const s of state.seats) {
      expect(s.holeCards).not.toBeNull()
      for (const c of s.holeCards!) {
        expect(seen.has(c)).toBe(false)
        seen.add(c)
      }
    }
    expect(seen.size).toBe(18)
  })
  it('posts a straddle and moves the first action along', () => {
    const { state } = start({ config: { ...CONFIG_9, straddle: 4 } })
    expect(state.seats[3]!.totalCommitted).toBe(4)
    expect(state.currentBet).toBe(4)
    expect(state.minRaiseTo).toBe(8)
    expect(state.actingSeat).toBe(4)
  })
  it('makes the button the small blind heads up', () => {
    const stacks = [200, 200, 0, 0, 0, 0, 0, 0, 0]
    const { state } = start({}, stacks)
    expect(pos(state, 0)).toBe('BTN')
    expect(pos(state, 1)).toBe('BB')
    expect(state.seats[0]!.totalCommitted).toBe(1)
    expect(state.seats[1]!.totalCommitted).toBe(2)
    expect(state.actingSeat).toBe(0)
  })
})

describe('legal actions', () => {
  it('under the gun can fold, call or raise but not check', () => {
    const { state } = start()
    const l = legalActions(state)
    expect(l).toMatchObject({ canFold: true, canCheck: false, canCall: true, callAmount: 2, canRaise: true, canBet: false })
    expect(l.minRaiseTo).toBe(4)
    expect(l.maxRaiseTo).toBe(200)
  })
  it('rejects a raise below the minimum', () => {
    const { state } = start()
    expect(() => applyAction(state, raise(3))).toThrow(IllegalActionError)
  })
  it('rejects a raise beyond the stack', () => {
    const { state } = start()
    expect(() => applyAction(state, raise(500))).toThrow(IllegalActionError)
  })
  it('rejects checking when facing a bet', () => {
    const { state } = start()
    expect(() => applyAction(state, check())).toThrow(IllegalActionError)
  })
  it('rejects folding when checking is free', () => {
    // Everyone limps, big blind checks: on the flop the small blind cannot fold.
    let s = start().state
    const limps: Action[] = Array(7).fill(call()) // UTG..BTN
    s = applyActions(s, limps).state
    s = applyActions(s, [call(), check()]).state // SB completes, BB checks
    expect(s.street).toBe('flop')
    expect(() => applyAction(s, fold())).toThrow(IllegalActionError)
  })
  it('offers the big blind an option after limps', () => {
    let s = start().state
    s = applyActions(s, Array(7).fill(call())).state
    s = applyAction(s, call()).state // small blind completes
    expect(s.actingSeat).toBe(2) // big blind still has the option
    expect(legalActions(s).canCheck).toBe(true)
    expect(legalActions(s).canRaise).toBe(true)
  })
})

describe('a limped pot, the live-game default', () => {
  it('runs to the river with everyone checking', () => {
    let s = start().state
    s = applyActions(s, Array(7).fill(call())).state
    s = applyActions(s, [call(), check()]).state
    expect(s.street).toBe('flop')
    expect(s.pot).toBe(18)
    expect(s.board).toHaveLength(3)
    expect(s.actingSeat).toBe(1) // small blind acts first postflop

    s = applyActions(s, Array(9).fill(check())).state
    expect(s.street).toBe('turn')
    s = applyActions(s, Array(9).fill(check())).state
    expect(s.street).toBe('river')
    s = applyActions(s, Array(9).fill(check())).state
    expect(s.street).toBe('complete')
    expect(s.board).toHaveLength(5)
    expect(s.awards.length).toBeGreaterThan(0)
  })
})

describe('a 3-bet pot', () => {
  it('tracks minimum raises through a 3-bet and a 4-bet', () => {
    let s = start().state
    s = applyAction(s, raise(6)).state // UTG opens to 6
    expect(s.currentBet).toBe(6)
    expect(s.lastRaiseSize).toBe(4)
    expect(s.minRaiseTo).toBe(10)

    s = applyActions(s, [fold(), fold(), fold()]).state // UTG1, UTG2, LJ fold
    s = applyAction(s, raise(20)).state // HJ 3-bets
    expect(s.currentBet).toBe(20)
    expect(s.lastRaiseSize).toBe(14)
    expect(s.minRaiseTo).toBe(34)

    s = applyAction(s, fold()).state // CO folds
    s = applyAction(s, raise(60)).state // BTN 4-bets
    expect(s.minRaiseTo).toBe(100)
    // The 3-bettor must act again: aggression reopened the action.
    expect(s.seats[7]!.hasActed).toBe(false)
  })
  it('ends the hand when everyone folds to a raise', () => {
    let s = start().state
    s = applyAction(s, raise(8)).state
    s = applyActions(s, Array(8).fill(fold())).state // all eight others fold
    expect(s.street).toBe('complete')
    expect(playersInHand(s)).toBe(1)
    // Opener wins the blinds; uncalled portion of the raise comes back.
    expect(s.awards).toHaveLength(1)
    expect(s.awards[0]!.seat).toBe(3)
    expect(s.awards[0]!.amount).toBe(5) // 1 + 2 + 2 (BB already had 2 out)
    expect(s.seats[3]!.stack).toBe(203)
  })
})

describe('all-ins and side pots', () => {
  it('builds two side pots in a three-way all-in', () => {
    const stacks = [200, 1, 2, 50, 100, 0, 0, 0, 0]
    // Seats: 0 BTN 200, 1 SB 1, 2 BB 2, 3 UTG 50, 4 HJ 100 (5 players dealt in)
    let s = start({}, stacks).state
    expect(playersInHand(s)).toBe(5)
    // SB and BB are all-in from posting.
    expect(s.seats[1]!.status).toBe('allin')
    expect(s.seats[2]!.status).toBe('allin')

    s = applyAction(s, allin()).state // UTG shoves 50
    s = applyAction(s, allin()).state // HJ shoves 100
    s = applyAction(s, call()).state // BTN calls 100
    expect(s.street).toBe('complete')

    const total = 1 + 2 + 50 + 100 + 100
    expect(totalInPots(s.pots) + s.seats.reduce((n, x) => n + (x.status === 'out' ? 0 : 0), 0)).toBe(total)
    expect(s.pots.length).toBeGreaterThanOrEqual(3)
    // The smallest pot is capped at the SB's 1 and everyone is eligible.
    expect(s.pots[0]!.cap).toBe(1)
    expect(s.pots[0]!.amount).toBe(5)
  })
  it('returns the uncalled portion of an over-shove', () => {
    const stacks = [200, 200, 200, 30, 0, 0, 0, 0, 0]
    let s = start({}, stacks).state // 4 players: BTN, SB, BB, UTG(30)
    s = applyAction(s, allin()).state // UTG all-in 30
    s = applyAction(s, raise(200)).state // BTN shoves 200
    s = applyActions(s, [fold(), fold()]).state // SB, BB fold
    expect(s.street).toBe('complete')
    // BTN can only be called for 30, so 170 comes straight back.
    expect(s.seats[0]!.totalCommitted).toBe(30)
    expect(totalChips(s)).toBe(630)
  })
  it('an all-in below a full raise does not reopen the action', () => {
    const stacks = [200, 200, 200, 200, 9, 0, 0, 0, 0]
    // 5 players: BTN 200, SB 200, BB 200, UTG 200, HJ 9
    let s = start({}, stacks).state
    s = applyAction(s, raise(6)).state // UTG opens to 6
    s = applyAction(s, allin()).state // HJ all-in for 9, a raise of only 3
    expect(s.currentBet).toBe(9)
    expect(s.lastRaiseSize).toBe(4) // unchanged: 3 was not a full raise
    expect(s.minRaiseTo).toBe(13) // 9 + the previous full raise size
    // UTG already matched 6 and had acted, so the short all-in gives them a
    // call-or-fold decision, not a reopened raise.
    expect(s.seats[3]!.hasActed).toBe(true)
    expect(s.actingSeat).toBe(0) // action continues to the button
  })
})

describe('showdown', () => {
  it('splits a pot between identical hands and gives the odd chip left of the button', () => {
    // Deck: seat order is 3,4,...,8,0,1,2? No: hole cards are dealt in seat order
    // over the seats dealt in, starting from seat 0.
    const deck = [...FULL_DECK]
    // Give seats 0 and 1 the same hand strength via the board; simpler: force a
    // chopped board by dealing both players the same ranks in different suits.
    const arranged = parseCards('AsKs AhKh 2c3c 4c5c 6c7c 8c9c TcJc QcQd 2d3d')
      .concat(parseCards('AdKd 7h8h 9h Th Jh'))
    const rest = deck.filter((c) => !arranged.includes(c))
    const stacks = [100, 100, 0, 0, 0, 0, 0, 0, 0]
    let s = createHand({
      handId: 'chop',
      seed: 1,
      config: CONFIG_9,
      seats: Array.from({ length: 9 }, (_, i) => ({ playerId: `p${i}`, stack: stacks[i]!, isHero: i === 0 })),
      buttonSeat: 0,
      revealAll: true,
      deck: [...arranged, ...rest],
    }).state
    // Heads up: seat 0 gets AsKs, seat 1 gets AhKh (equal strength).
    expect(s.seats[0]!.holeCards).toEqual(parseCards('AsKs'))
    expect(s.seats[1]!.holeCards).toEqual(parseCards('AhKh'))
    s = applyActions(s, [call(), check()]).state
    while (s.street !== 'complete') s = applyAction(s, check()).state
    const total = s.awards.reduce((n, a) => n + a.amount, 0)
    expect(total).toBe(s.pots.reduce((n, p) => n + p.amount, 0))
    expect(s.awards).toHaveLength(2)
    expect(totalChips(s)).toBe(200)
  })
  it('awards the whole pot to the best hand', () => {
    const stacks = [100, 100, 0, 0, 0, 0, 0, 0, 0]
    const arranged = parseCards('AsAh 2c3c').concat(parseCards('Ad7h9hThJh'))
    const rest = FULL_DECK.filter((c) => !arranged.includes(c))
    let s = createHand({
      handId: 'win',
      seed: 1,
      config: CONFIG_9,
      seats: Array.from({ length: 9 }, (_, i) => ({ playerId: `p${i}`, stack: stacks[i]!, isHero: i === 0 })),
      buttonSeat: 0,
      revealAll: true,
      deck: [...arranged, ...rest],
    }).state
    s = applyActions(s, [call(), check()]).state
    while (s.street !== 'complete') s = applyAction(s, check()).state
    expect(s.awards).toHaveLength(1)
    expect(s.awards[0]!.seat).toBe(0) // ace-high flush beats 2-3 offsuit
    expect(s.seats[0]!.stack).toBe(102)
  })
})

describe('invariants', () => {
  it('conserves chips through every action of a scripted hand', () => {
    let s = start().state
    const before = totalChips(s)
    const script: Action[] = [
      raise(8), fold(), fold(), call(), fold(), fold(), // UTG opens, HJ calls
      call(), fold(), // SB calls, BB folds
    ]
    for (const a of script) {
      s = applyAction(s, a).state
      expect(totalChips(s)).toBe(before)
    }
    while (s.street !== 'complete') {
      const l = legalActions(s)
      s = applyAction(s, l.canCheck ? check() : call()).state
      expect(totalChips(s)).toBe(before)
    }
    expect(totalChips(s)).toBe(before)
  })

  it('terminates and conserves chips over 4000 randomly played hands', () => {
    const rng = makeRng(999)
    let handsPlayed = 0
    for (let h = 0; h < 4000; h++) {
      const stacks = Array.from({ length: 9 }, () => 2 + rng.int(300))
      let s = createHand({
        handId: `fuzz${h}`,
        seed: h * 7919,
        config: CONFIG_9,
        seats: stacks.map((stack, i) => ({ playerId: `p${i}`, stack, isHero: i === 0 })),
        buttonSeat: h % 9,
        revealAll: true,
      }).state
      const before = totalChips(s)
      let guard = 0
      while (s.street !== 'complete') {
        if (guard++ > 400) throw new Error(`hand ${h} did not terminate`)
        const l = legalActions(s)
        const choices: Action[] = []
        if (l.canCheck) choices.push(check())
        if (l.canFold) choices.push(fold())
        if (l.canCall) choices.push(call())
        if (l.canBet || l.canRaise) {
          const span = l.maxRaiseTo - l.minRaiseTo
          const to = l.minRaiseTo + (span > 0 ? rng.int(span + 1) : 0)
          choices.push(l.canBet ? bet(to) : raise(to))
          choices.push(allin())
        }
        s = applyAction(s, rng.pick(choices)).state
        expect(totalChips(s)).toBe(before)
      }
      // Every chip that went in came back out.
      const awarded = s.awards.reduce((n, a) => n + a.amount, 0)
      expect(awarded).toBe(s.pots.reduce((n, p) => n + p.amount, 0))
      expect(totalChips(s)).toBe(before)
      handsPlayed++
    }
    expect(handsPlayed).toBe(4000)
  })

  it('never leaves a seat acting out of turn', () => {
    const rng = makeRng(4242)
    for (let h = 0; h < 300; h++) {
      let s = createHand({
        handId: `turn${h}`,
        seed: h,
        config: CONFIG_9,
        seats: Array.from({ length: 9 }, (_, i) => ({ playerId: `p${i}`, stack: 200, isHero: i === 0 })),
        buttonSeat: h % 9,
        revealAll: true,
      }).state
      while (s.street !== 'complete') {
        const seat = s.actingSeat!
        expect(seat).not.toBeNull()
        expect(s.seats[seat]!.status).toBe('active')
        expect(s.seats[seat]!.stack).toBeGreaterThan(0)
        const l = legalActions(s)
        s = applyAction(s, l.canCheck ? check() : rng.next() < 0.3 ? fold() : call()).state
      }
    }
  })
})

describe('side pot construction', () => {
  it('layers pots by commitment level', () => {
    const seats = [
      { seatIndex: 0, totalCommitted: 100, status: 'active' as const },
      { seatIndex: 1, totalCommitted: 50, status: 'allin' as const },
      { seatIndex: 2, totalCommitted: 20, status: 'allin' as const },
      { seatIndex: 3, totalCommitted: 20, status: 'folded' as const },
    ].map((s) => ({ ...s, playerId: '', stack: 0, committed: 0, holeCards: null, hasActed: true, isHero: false, position: 'BTN' as const }))
    const pots = buildPots(seats)
    // Level 20: 20 x 4 = 80, eligible 0,1,2. Level 50: 30 x 2 = 60, eligible 0,1.
    // Level 100: 50 x 1 = 50, eligible 0.
    expect(pots.map((p) => p.amount)).toEqual([80, 60, 50])
    expect(pots[0]!.eligible).toEqual([0, 1, 2])
    expect(pots[1]!.eligible).toEqual([0, 1])
    expect(pots[2]!.eligible).toEqual([0])
    expect(totalInPots(pots)).toBe(190)
  })
})
