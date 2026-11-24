import { describe, it, expect } from 'vitest'
import {
  nearestArchetype,
  newRealPlayer,
  observedAxes,
  profileFromObservations,
  confidenceFor,
  type RealPlayer,
} from './from-observations'
import { summariseProfile } from './profile'
import { NUM_COMBOS } from '../engine/hand-classes'
import { actionDistribution, aggressionProb, effectiveVpip, makeContext } from './decide'
import type { DecisionNode } from './node'
import type { PosGroup } from '../engine/positions'

function player(partial: Partial<RealPlayer['observed']>, handsObserved = 200): RealPlayer {
  const p = newRealPlayer('Test')
  p.handsObserved = handsObserved
  p.observed = { ...p.observed, ...partial }
  return p
}

function preflopNode(posGroup: PosGroup): DecisionNode {
  const bb = 2
  return {
    street: 'preflop', position: 'UTG', posGroup, inPosition: false, playersInHand: 9,
    limpers: 0, raisesBefore: 0, callersAfterRaise: 0, facingBet: bb, pot: 3, stack: 400,
    committed: 0, currentBet: bb, minRaiseTo: 4, maxRaiseTo: 400, potType: 'limped',
    wasAggressor: false, betPreviousStreet: false, facingPreviousAggressor: false, checkedAround: false, prevStreetCheckedThrough: false,
    board: [], spr: Infinity, bb,
    legal: { canFold: true, canCheck: false, canCall: true, callAmount: bb, canBet: false, canRaise: true, minRaiseTo: 4, maxRaiseTo: 400, raiseIsAllin: false },
  }
}

describe('matching notes to an archetype', () => {
  it('recognises the station described in the playbook', () => {
    // "Limps constantly, calls raises, calls down, almost never raises."
    const p = player({
      preflop: { vpip: 0.55, pfr: 0.05, limp: 0.3 },
      postflop: { flop: { foldToCbet: 0.15, aggressionFactor: 0.2 } },
    })
    expect(nearestArchetype(p.observed).archetype).toBe('LP')
  })

  it('recognises a maniac', () => {
    const p = player({
      preflop: { vpip: 0.68, pfr: 0.55 },
      postflop: { flop: { foldToCbet: 0.12, aggressionFactor: 4.5 } },
    })
    expect(nearestArchetype(p.observed).archetype).toBe('MANIAC')
  })

  it('recognises a rock', () => {
    const p = player({
      preflop: { vpip: 0.13, pfr: 0.04 },
      postflop: { flop: { foldToCbet: 0.4, aggressionFactor: 0.4 } },
    })
    expect(nearestArchetype(p.observed).archetype).toBe('TP')
  })

  it('recognises a reg', () => {
    const p = player({
      preflop: { vpip: 0.22, pfr: 0.19 },
      postflop: { flop: { foldToCbet: 0.35, aggressionFactor: 2.1 } },
    })
    expect(nearestArchetype(p.observed).archetype).toBe('TAG')
  })

  it('separates a competent loose-aggressive player from a maniac by folding', () => {
    // The playbook's own test: both are loose and aggressive, so ask the one
    // question that splits them, which is whether they ever fold. Looseness is
    // held equal here on purpose -- a player at 40% VPIP is a loose-aggressive
    // regular whatever else they do, because a maniac plays two thirds of hands.
    const common = { preflop: { vpip: 0.55, pfr: 0.47 } }
    const folds = player({ ...common, postflop: { flop: { foldToCbet: 0.34, aggressionFactor: 2.8 } } })
    const never = player({ ...common, postflop: { flop: { foldToCbet: 0.1, aggressionFactor: 4.4 } } })
    expect(nearestArchetype(folds.observed).archetype).toBe('LAG')
    expect(nearestArchetype(never.observed).archetype).toBe('MANIAC')
  })

  it('weights looseness most heavily, as the playbook does', () => {
    // Someone who plays 40% of hands is a loose-aggressive regular even if they
    // never fold, because the first axis is how many hands they play.
    const p = player({
      preflop: { vpip: 0.4, pfr: 0.34 },
      postflop: { flop: { foldToCbet: 0.1, aggressionFactor: 4.4 } },
    })
    expect(nearestArchetype(p.observed).archetype).toBe('LAG')
  })

  it('reports which axes it actually used', () => {
    const sparse = player({ preflop: { vpip: 0.5 } })
    expect(nearestArchetype(sparse.observed).axesUsed).toEqual(['vpip'])
    const full = player({
      preflop: { vpip: 0.5, pfr: 0.1 },
      postflop: { flop: { foldToCbet: 0.2, aggressionFactor: 0.3 } },
      showdown: { wtsd: 0.4 },
    })
    expect(nearestArchetype(full.observed).axesUsed.length).toBe(5)
  })

  it('averages per-position notes by how many seats each group covers', () => {
    const p = player({
      preflop: { byPosition: { EP: { vpip: 0.1 }, LP: { vpip: 0.5 } } },
    })
    // EP covers three seats, LP two: (3*0.1 + 2*0.5) / 5 = 0.26
    expect(observedAxes(p.observed).vpip).toBeCloseTo(0.26, 6)
  })
})

describe('deriving a playable profile', () => {
  it('hits the observed overall entry rate', () => {
    const p = player({ preflop: { vpip: 0.45, pfr: 0.08 } })
    const { profile } = profileFromObservations(p)
    const s = summariseProfile(profile)
    expect(Math.abs(s.vpip - 0.45)).toBeLessThan(0.02)
    expect(Math.abs(s.pfr - 0.08)).toBeLessThan(0.02)
  })

  it('keeps the archetype positional shape when only an overall rate is known', () => {
    const p = player({ preflop: { vpip: 0.3, pfr: 0.25 } })
    const { profile } = profileFromObservations(p)
    // Still tighter early than late, because that is how the type plays.
    expect(profile.preflop.vpip.EP).toBeLessThan(profile.preflop.vpip.LP)
  })

  it('honours per-position notes exactly', () => {
    const p = player({ preflop: { byPosition: { EP: { vpip: 0.08, pfr: 0.07 }, LP: { vpip: 0.6 } } } })
    const { profile } = profileFromObservations(p)
    expect(profile.preflop.vpip.EP).toBeCloseTo(0.08, 6)
    expect(profile.preflop.vpip.LP).toBeCloseTo(0.6, 6)
  })

  it('never lets the raising rate exceed the entry rate', () => {
    const p = player({ preflop: { vpip: 0.2, pfr: 0.9 } })
    const { profile } = profileFromObservations(p)
    for (const g of ['EP', 'MP', 'LP', 'SB', 'BB'] as PosGroup[]) {
      expect(profile.preflop.pfr[g]).toBeLessThanOrEqual(profile.preflop.vpip[g])
    }
  })

  it('a logged station will not fold to a flop bet', () => {
    const p = player({
      preflop: { vpip: 0.6, pfr: 0.03 },
      postflop: { flop: { foldToCbet: 0.08, aggressionFactor: 0.15 } },
    })
    const { profile } = profileFromObservations(p)
    expect(profile.postflop.flop.callDownFactor).toBeGreaterThan(0.7)
    expect(profile.postflop.flop.foldToBet.midPair).toBeLessThan(0.1)
  })

  it('borrows an untracked street from one you did track', () => {
    const p = player({ postflop: { flop: { cbet: 0.9 } } })
    const { profile } = profileFromObservations(p)
    expect(profile.postflop.flop.cbet).toBeCloseTo(0.9, 6)
    expect(profile.postflop.turn.cbet).toBeCloseTo(0.9, 6)
  })

  it('uses the observed opening size', () => {
    const p = player({ sizing: { openBb: 5 } })
    const { profile } = profileFromObservations(p)
    expect(profile.preflop.openSize.options.map((o) => o.v)).toContain(5)
  })

  it('plays the same way every time for the same notebook entry', () => {
    const p = player({ preflop: { vpip: 0.5, pfr: 0.1 } })
    const a = profileFromObservations(p).profile
    const b = profileFromObservations(p).profile
    expect(summariseProfile(a)).toEqual(summariseProfile(b))
  })

  it('produces a profile the decision engine can actually play', () => {
    const p = player({
      preflop: { vpip: 0.52, pfr: 0.06, limp: 0.35, threeBet: 0.015, foldTo3Bet: 0.4 },
      postflop: { flop: { cbet: 0.2, foldToCbet: 0.12, aggressionFactor: 0.25 } },
      showdown: { wtsd: 0.45 },
      sizing: { openBb: 4, cbetPot: 0.4 },
    })
    const { profile, confidence, fromObservation } = profileFromObservations(p)
    expect(confidence).toBe('high')
    expect(fromObservation.length).toBeGreaterThan(4)

    const ctx = makeContext(preflopNode('MP'), profile, 'steady')
    let enter = 0
    for (let ci = 0; ci < NUM_COMBOS; ci++) {
      const d = actionDistribution(ci, ctx)
      expect(d.fold + d.check + d.call + aggressionProb(d)).toBeCloseTo(1, 6)
      enter += d.call + aggressionProb(d)
    }
    // The realised frequency matches the derived parameter, as for any bot.
    expect(Math.abs(enter / NUM_COMBOS - effectiveVpip(profile, 'MP'))).toBeLessThan(0.01)
  })

  it('an unobserved player still plays as its nearest archetype', () => {
    const p = newRealPlayer('Unknown')
    const { profile, confidence } = profileFromObservations(p)
    expect(confidence).toBe('none')
    expect(summariseProfile(profile).vpip).toBeGreaterThan(0)
  })

  it('scales confidence with how much you watched', () => {
    expect(confidenceFor(5, 4)).toBe('none')
    expect(confidenceFor(25, 4)).toBe('low')
    expect(confidenceFor(60, 4)).toBe('medium')
    expect(confidenceFor(300, 4)).toBe('high')
    // Plenty of hands but only one number logged is still thin.
    expect(confidenceFor(300, 1)).toBe('low')
  })
})
