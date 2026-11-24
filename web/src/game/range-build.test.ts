import { describe, it, expect } from 'vitest'
import { makeProfile } from '../bots/jitter'
import { dealTraits } from '../bots/traits'
import { makeRng } from '../engine/rng'
import { topPercent } from '../engine/ranking'
import { legalActions } from '../engine/state/hand'
import { call, check, fold } from '../engine/state/types'
import { scoreRange } from '../scoring/range-accuracy'
import { addHand, emptyHud } from './hud'
import { RangeBuildHand } from './range-build'
import { Session } from './session'
import { ARCHETYPES } from '../bots/profile'

function makeSession(seed: number, opponents = 3) {
  const rng = makeRng(seed)
  const profiles = Array.from({ length: 5 }, (_, i) =>
    dealTraits(makeProfile(ARCHETYPES[(seed + i) % ARCHETYPES.length]!, seed * 31 + i, { id: `b${i}`, name: `B${i}` }), rng),
  )
  return new Session(
    {
      config: { seats: 6, sb: 1, bb: 2, minBuyIn: 40, maxBuyIn: 1000 },
      heroSeat: 0,
      heroBuyIn: 200,
      gearFrequency: 'off',
      seed,
      watchFoldedHands: true,
      heroPosition: 'rotate',
      dealtSeats: opponents + 1,
    },
    profiles,
  )
}

const scorer = { rangeAccuracy: scoreRange }

/** Play one hand to the end, locking a top-30% read whenever asked. */
function playOut(hand: RangeBuildHand, heroPolicy: 'passive' | 'foldFirst') {
  const seen: { trigger: string; required: number[]; heroObserving: boolean }[] = []
  let guard = 0
  for (;;) {
    if (guard++ > 2000) throw new Error('hand did not finish')
    const r = hand.step()
    if (r === 'complete') return seen
    if (r === 'reading') {
      const o = hand.open!
      seen.push({ trigger: o.trigger, required: [...o.required], heroObserving: hand.heroObserving })
      expect(() => hand.heroAct(check())).toThrow()
      for (const s of o.required) {
        hand.setDraft(s, topPercent(30))
        hand.lock(s)
      }
      expect(hand.open).toBeNull()
    } else if (r === 'heroTurn') {
      const legal = legalActions(hand.controller.state)
      if (heroPolicy === 'foldFirst' && legal.canFold) hand.heroAct(fold())
      else hand.heroAct(legal.canCheck ? check() : call())
    }
  }
}

describe('range builder checkpoints', () => {
  it('deals only the seats asked for', () => {
    const session = makeSession(4, 2)
    const c = session.startHand()
    expect(c.state.seats.filter((s) => s.status !== 'out')).toHaveLength(3)
  })

  it('asks for reads at hero decisions only for opponents who acted, and grades only afterwards', async () => {
    for (let seed = 1; seed <= 12; seed++) {
      const session = makeSession(seed)
      const hand = new RangeBuildHand(session.startHand())
      await expect(hand.score(scorer)).rejects.toThrow()
      const seen = playOut(hand, 'passive')
      for (const s of seen) {
        expect(s.required.length).toBeGreaterThan(0)
        expect(s.required).not.toContain(0)
        if (s.trigger === 'afterAction') {
          expect(s.heroObserving).toBe(true)
          expect(s.required).toHaveLength(1)
        }
      }
      const scored = await hand.score(scorer)
      expect(scored).toHaveLength(hand.checkpoints.length)
      for (const cp of scored) {
        for (const r of cp.reads) {
          expect(r.accuracy.f1).toBeGreaterThanOrEqual(0)
          expect(r.accuracy.f1).toBeLessThanOrEqual(1)
          expect(r.baselineAccuracy.f1).toBeGreaterThanOrEqual(0)
          expect(r.heldClass).not.toBeNull()
        }
      }
      session.finishHand(hand.controller.toRecord())
    }
  })

  it('keeps asking after hero folds, one opponent per action, to the end of the hand', () => {
    let sawObserving = false
    for (let seed = 20; seed < 40; seed++) {
      const session = makeSession(seed, 4)
      const hand = new RangeBuildHand(session.startHand())
      const seen = playOut(hand, 'foldFirst')
      const after = seen.filter((s) => s.trigger === 'afterAction')
      if (after.length > 0) sawObserving = true
      // Hero folded at the first chance, so at most one read was at a hero decision.
      expect(seen.filter((s) => s.trigger === 'heroTurn').length).toBeLessThanOrEqual(1)
    }
    expect(sawObserving).toBe(true)
  })

  it('stores the true range as it was when the read was taken', () => {
    const session = makeSession(7)
    const controller = session.startHand()
    const hand = new RangeBuildHand(controller)
    let guard = 0
    while (guard++ < 500) {
      const r = hand.step()
      if (r === 'reading') {
        const seat = hand.open!.required[0]!
        const atOpen = hand.open!.truth.get(seat)!
        expect(Array.from(atOpen)).toEqual(Array.from(controller.trackers.get(seat)!.weights))
        return
      }
      if (r === 'heroTurn') hand.heroAct(legalActions(controller.state).canCheck ? check() : call())
      if (r === 'complete') break
    }
  })
})

describe('HUD tally', () => {
  it('counts what each opponent did over finished hands', () => {
    const session = makeSession(3)
    const huds = new Map<number, ReturnType<typeof emptyHud>>()
    for (let i = 0; i < 30; i++) {
      const hand = new RangeBuildHand(session.startHand())
      playOut(hand, 'passive')
      const record = hand.controller.toRecord()
      session.finishHand(record)
      for (const s of record.finalState.seats) {
        if (s.isHero || s.status === 'out') continue
        huds.set(s.seatIndex, addHand(huds.get(s.seatIndex) ?? emptyHud(), record.finalState, s.seatIndex, i + 1))
      }
    }
    for (const h of huds.values()) {
      expect(h.handsSeen).toBe(30)
      expect(h.vpip.n).toBeLessThanOrEqual(h.vpip.of)
      expect(h.pfr.n).toBeLessThanOrEqual(h.vpip.n)
      expect(h.stab.n).toBeLessThanOrEqual(h.stab.of)
      expect(h.shown.length).toBeLessThanOrEqual(8)
    }
  })
})
