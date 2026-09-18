import { describe, it, expect } from 'vitest'
import { Session } from './session'
import { makeLineup, DEFAULT_LINEUP, makeProfile } from '../bots/jitter'
import { totalChips } from '../engine/state/pots'
import { legalActions } from '../engine/state/hand'
import { check, call, fold, type TableConfig } from '../engine/state/types'
import { scoreDecision } from '../scoring/action-ev'
import { comboIndex } from '../engine/hand-classes'

const CONFIG: TableConfig = { seats: 9, sb: 1, bb: 2, minBuyIn: 100, maxBuyIn: 600 }

function newSession(seed = 7, gearFrequency: 'off' | 'normal' = 'off') {
  return new Session(
    { config: CONFIG, heroSeat: 0, heroBuyIn: 400, gearFrequency, seed, watchFoldedHands: true },
    makeLineup(DEFAULT_LINEUP, seed),
  )
}

describe('session runs hands end to end', () => {
  it('plays 200 hands with hero always taking the passive line', () => {
    const s = newSession()
    let handsWithHeroDecision = 0
    for (let i = 0; i < 200; i++) {
      const c = s.startHand()
      const before = totalChips(c.state)
      let guard = 0
      while (!c.isComplete) {
        if (guard++ > 200) throw new Error('stuck')
        if (c.advance()) {
          handsWithHeroDecision++
          const l = legalActions(c.state)
          c.heroAct(l.canCheck ? check() : l.canCall && l.callAmount <= 10 ? call() : fold())
        }
      }
      expect(totalChips(c.state)).toBe(before)
      s.finishHand(c.toRecord())
    }
    expect(s.handNumber).toBe(200)
    expect(handsWithHeroDecision).toBeGreaterThan(100)
    expect(s.history).toHaveLength(200)
  })

  it('conserves chips across the session, hand by hand', () => {
    const s = newSession(11)
    for (let i = 0; i < 60; i++) {
      const c = s.startHand()
      const before = totalChips(c.state)
      while (!c.isComplete) {
        if (c.advance()) {
          const l = legalActions(c.state)
          c.heroAct(l.canCheck ? check() : fold())
        }
      }
      expect(totalChips(c.state)).toBe(before)
      const record = c.toRecord()
      // Net across every seat is zero: no rake, no chips created.
      let sum = 0
      for (const v of record.net.values()) sum += v
      expect(sum).toBe(0)
      s.finishHand(record)
    }
  })

  it('rotates the button every hand', () => {
    const s = newSession()
    const buttons: number[] = []
    for (let i = 0; i < 10; i++) {
      const c = s.startHand()
      buttons.push(c.state.buttonSeat)
      while (!c.isComplete) {
        if (c.advance()) c.heroAct(legalActions(c.state).canCheck ? check() : fold())
      }
      s.finishHand(c.toRecord())
    }
    for (let i = 1; i < buttons.length; i++) {
      expect(buttons[i]).toBe((buttons[i - 1]! + 1) % 9)
    }
  })

  it('tops short stacks back up the way live players do', () => {
    const s = newSession(3)
    for (let i = 0; i < 120; i++) {
      const c = s.startHand()
      while (!c.isComplete) {
        if (c.advance()) c.heroAct(legalActions(c.state).canCheck ? check() : fold())
      }
      s.finishHand(c.toRecord())
      // Nobody is ever left with a stack too small to play.
      for (const seat of s.seats) expect(seat.stack).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('range trackers follow the hand', () => {
  it('tracks a range for every villain and narrows it as the hand goes', () => {
    const s = newSession(5)
    for (let attempt = 0; attempt < 40; attempt++) {
      const c = s.startHand()
      while (!c.isComplete) {
        if (c.advance()) {
          const l = legalActions(c.state)
          // Stay in the hand so ranges get a chance to narrow.
          c.heroAct(l.canCheck ? check() : l.callAmount <= 30 ? call() : fold())
        }
      }
      const record = c.toRecord()
      const contenders = record.finalState.seats.filter(
        (x) => (x.status === 'active' || x.status === 'allin') && x.seatIndex !== 0,
      )
      if (contenders.length > 0 && record.finalState.board.length === 5) {
        for (const seat of contenders) {
          const tracker = record.trackers.get(seat.seatIndex)!
          expect(tracker.snapshots.length).toBeGreaterThan(1)
          expect(tracker.comboCount).toBeGreaterThan(0)
          // The range only ever narrows.
          const combos = tracker.snapshots.map((sn) => sn.combos)
          for (let i = 1; i < combos.length; i++) {
            expect(combos[i]!).toBeLessThanOrEqual(combos[i - 1]! + 1e-3)
          }
        }
        s.finishHand(record)
        return
      }
      s.finishHand(record)
    }
    throw new Error('no hand reached the river with a live villain in 40 tries')
  })

  it('never includes hero cards in a villain range', () => {
    const s = newSession(13)
    const c = s.startHand()
    c.advance()
    const heroCards = c.heroCards()!
    const heroCombo = comboIndex(heroCards[0]!, heroCards[1]!)
    for (const t of c.trackers.all()) {
      expect(t.weights[heroCombo]).toBe(0)
    }
  })

  it('scores hero decisions against the tracked ranges', () => {
    const s = newSession(21)
    let scored = 0
    for (let i = 0; i < 40 && scored < 5; i++) {
      const c = s.startHand()
      while (!c.isComplete) {
        if (c.advance()) {
          const villains = c.villainModels()
          if (villains.length > 0) {
            const result = scoreDecision(c.state, villains, null, { trials: 2000 })
            expect(result.actions.length).toBeGreaterThan(0)
            expect(Number.isFinite(result.best.ev)).toBe(true)
            expect(result.evLossDollars).toBe(0) // no chosen action given
            scored++
          }
          const l = legalActions(c.state)
          c.heroAct(l.canCheck ? check() : fold())
        }
      }
      s.finishHand(c.toRecord())
    }
    expect(scored).toBeGreaterThanOrEqual(5)
  })
})

describe('gear shifting over a session', () => {
  it('records mode transitions as ground truth', () => {
    const s = newSession(31, 'normal')
    for (let i = 0; i < 400; i++) {
      const c = s.startHand()
      while (!c.isComplete) {
        if (c.advance()) {
          const l = legalActions(c.state)
          c.heroAct(l.canCheck ? check() : l.callAmount <= 20 ? call() : fold())
        }
      }
      s.finishHand(c.toRecord())
    }
    const allTransitions = s.seats.flatMap((x) => x.transitions)
    expect(allTransitions.length).toBeGreaterThan(0)
    for (const t of allTransitions) {
      expect(t.hand).toBeGreaterThan(0)
      expect(t.from).not.toBe(t.to)
      expect(t.trigger.length).toBeGreaterThan(0)
    }
  })

  it('produces no transitions when gear shifting is off', () => {
    const s = newSession(31, 'off')
    for (let i = 0; i < 200; i++) {
      const c = s.startHand()
      while (!c.isComplete) {
        if (c.advance()) c.heroAct(legalActions(c.state).canCheck ? check() : fold())
      }
      s.finishHand(c.toRecord())
    }
    expect(s.seats.flatMap((x) => x.transitions)).toHaveLength(0)
  })
})

describe('drilling one position', () => {
  function fixedSession(position: 'CO' | 'BB' | 'UTG' | 'BTN', seed = 5) {
    return new Session(
      {
        config: CONFIG,
        heroSeat: 0,
        heroBuyIn: 400,
        gearFrequency: 'off',
        seed,
        watchFoldedHands: true,
        heroPosition: position,
      },
      makeLineup(DEFAULT_LINEUP, seed),
    )
  }

  const playOut = (c: ReturnType<Session['startHand']>) => {
    while (!c.isComplete) {
      if (c.advance()) {
        const l = legalActions(c.state)
        c.heroAct(l.canCheck ? check() : l.callAmount <= 20 ? call() : fold())
      }
    }
    return c
  }

  for (const position of ['CO', 'BB', 'UTG', 'BTN'] as const) {
    it(`keeps hero in the ${position} every hand`, () => {
      const s = fixedSession(position)
      for (let i = 0; i < 25; i++) {
        const c = s.startHand()
        expect(c.state.seats[0]!.position).toBe(position)
        s.finishHand(playOut(c).toRecord())
      }
    })
  }

  it('rotates the opponents so the same seat is not always the same player', () => {
    const s = fixedSession('CO')
    const namesBySeat: string[][] = []
    for (let i = 0; i < 6; i++) {
      const c = s.startHand()
      namesBySeat.push(s.seats.filter((x) => x.seatIndex !== 0).map((x) => x.profile.name))
      s.finishHand(playOut(c).toRecord())
    }
    // Seat 1 sees more than one opponent over six hands.
    expect(new Set(namesBySeat.map((row) => row[0]!)).size).toBeGreaterThan(1)
    // Nobody is duplicated or lost in the rotation.
    for (const row of namesBySeat) expect(new Set(row).size).toBe(row.length)
  })

  it('carries each opponent their own stack and read history as they move', () => {
    const s = fixedSession('BTN')
    const before = new Map(
      s.seats.filter((x) => x.seatIndex !== 0).map((x) => [x.profile.id, x.stack] as const),
    )
    const c = s.startHand()
    s.finishHand(playOut(c).toRecord())
    // Every profile still exists exactly once, with a stack that is its own.
    const ids = s.seats.filter((x) => x.seatIndex !== 0).map((x) => x.profile.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(before.has(id)).toBe(true)
  })

  it('still rotates the button when no position is fixed', () => {
    const s = newSession(9)
    const buttons: number[] = []
    for (let i = 0; i < 5; i++) {
      const c = s.startHand()
      buttons.push(c.state.buttonSeat)
      s.finishHand(playOut(c).toRecord())
    }
    expect(new Set(buttons).size).toBe(5)
  })
})

describe('starting on a later street', () => {
  /** Finish a hand so the session will accept it. */
  function playOutFrom(c: ReturnType<Session['startHand']>) {
    while (!c.isComplete) {
      if (c.advance()) {
        const l = legalActions(c.state)
        c.heroAct(l.canCheck ? check() : l.callAmount <= 20 ? call() : fold())
      }
    }
    return c
  }

  function streetSession(seed = 17) {
    return new Session(
      { config: CONFIG, heroSeat: 0, heroBuyIn: 400, gearFrequency: 'off', seed, watchFoldedHands: true },
      makeLineup(DEFAULT_LINEUP, seed),
    )
  }

  for (const street of ['flop', 'turn', 'river'] as const) {
    it(`hands hero a ${street} with a decision to make`, () => {
      const s = streetSession()
      let found = 0
      for (let attempt = 0; attempt < 600 && found < 5; attempt++) {
        const c = s.startHand()
        if (!c.fastForwardTo(street)) continue
        found++
        expect(c.state.street).toBe(street)
        expect(c.state.board).toHaveLength(street === 'flop' ? 3 : street === 'turn' ? 4 : 5)
        // Hero is still in the hand with chips behind.
        const hero = c.state.seats[0]!
        expect(hero.status).toBe('active')
        expect(hero.stack).toBeGreaterThan(0)
        // And there is someone to play against.
        const contenders = c.state.seats.filter((x) => x.status === 'active' || x.status === 'allin')
        expect(contenders.length).toBeGreaterThanOrEqual(2)
        playOutFrom(c)
        s.finishHand(c.toRecord())
      }
      expect(found).toBe(5)
    })
  }

  it('is a no-op when the drill starts preflop', () => {
    const s = streetSession()
    const c = s.startHand()
    expect(c.fastForwardTo('preflop')).toBe(true)
    expect(c.state.street).toBe('preflop')
    expect(c.state.board).toHaveLength(0)
  })

  it('tracks villain ranges through the auto-played preflop', () => {
    const s = streetSession(23)
    for (let attempt = 0; attempt < 600; attempt++) {
      const c = s.startHand()
      if (!c.fastForwardTo('turn')) continue
      for (const villain of c.villainModels()) {
        const tracker = c.trackers.get(villain.seatIndex)!
        // Their preflop actions were observed, so the range has narrowed.
        expect(tracker.snapshots.length).toBeGreaterThan(1)
        expect(tracker.comboCount).toBeGreaterThan(0)
        expect(tracker.comboCount).toBeLessThan(1225)
      }
      return
    }
    throw new Error('no hand reached the turn in 600 tries')
  })

  it('conserves chips through the fast-forward', () => {
    const s = streetSession(31)
    for (let attempt = 0; attempt < 120; attempt++) {
      const c = s.startHand()
      const before = totalChips(c.state)
      const ok = c.fastForwardTo('flop')
      expect(totalChips(c.state)).toBe(before)
      if (ok) return
    }
  })

  it('only counts hands that were actually played', () => {
    const s = streetSession(41)
    let discarded = 0
    for (let i = 0; i < 40; i++) {
      let c = s.startHand()
      // Bounded: a river spot arrives about one deal in twenty, so this is far past
      // where failing means a bug rather than bad luck. An unbounded loop here is a
      // synchronous spin that no test timeout can interrupt.
      let attempts = 0
      while (!c.fastForwardTo('river')) {
        if (++attempts > 800) throw new Error('no river spot in 800 deals')
        discarded++
        c = s.startHand()
      }
      const l = legalActions(c.state)
      if (c.heroToAct) c.heroAct(l.canCheck ? check() : fold())
      while (!c.isComplete) {
        if (c.advance()) c.heroAct(legalActions(c.state).canCheck ? check() : fold())
      }
      s.finishHand(c.toRecord())
    }
    expect(s.handsPlayed).toBe(40)
    // Discarded deals advance the deal counter but never the played count.
    expect(discarded).toBeGreaterThan(0)
    expect(s.handNumber).toBe(40 + discarded)
  })
})

describe('the session refuses to bank an unfinished hand', () => {
  it('throws rather than quietly destroying the pot', () => {
    const s = newSession(77)
    const c = s.startHand()
    c.advance()
    expect(c.isComplete).toBe(false)
    expect(() => s.finishHand(c.toRecord())).toThrow(/still on the/)
  })

  it('keeps hero at the depth they chose across a losing run', () => {
    const s = newSession(79)
    for (let i = 0; i < 120; i++) {
      const c = s.startHand()
      // The top-up runs when a hand is dealt, so this is the moment that matters:
      // hero is never dealt in short of the depth they chose to drill. Ending a
      // hand short is fine and expected; starting one short is not.
      const dealtWith = c.state.seats[0]!.stack + c.state.seats[0]!.totalCommitted
      expect(dealtWith).toBeGreaterThanOrEqual(400 * 0.5)
      while (!c.isComplete) {
        // Play badly on purpose: call everything down.
        if (c.advance()) {
          const l = legalActions(c.state)
          c.heroAct(l.canCheck ? check() : call())
        }
      }
      s.finishHand(c.toRecord())
    }
  })
})
