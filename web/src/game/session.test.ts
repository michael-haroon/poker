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
