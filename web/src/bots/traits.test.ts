import { describe, it, expect } from 'vitest'
import { analyseBoard, bucketOf, type Bucket } from '../engine/board'
import { parseCards, type Card } from '../engine/cards'
import { COMBO_HI, COMBO_LO, NUM_COMBOS } from '../engine/hand-classes'
import { makeRng } from '../engine/rng'
import { createHand, applyAction } from '../engine/state/hand'
import { call, check, type TableConfig } from '../engine/state/types'
import { actionDistribution, aggressionProb, makeContext } from './decide'
import { makeProfile } from './jitter'
import { buildNode, type DecisionNode } from './node'
import { POPULATION_PRIOR, PopulationTrackers } from './population'
import { ARCHETYPES, type Archetype, type Profile } from './profile'
import { dealTraits, TRAITS, TRAIT_IDS, withTraits } from './traits'

const BOARD = parseCards('Kh7d2c')

function flopNode(overrides: Partial<DecisionNode> = {}): DecisionNode {
  const bb = 2
  return {
    street: 'flop',
    position: 'CO',
    posGroup: 'LP',
    inPosition: true,
    playersInHand: 2,
    limpers: 0,
    raisesBefore: 1,
    callersAfterRaise: 1,
    facingBet: 0,
    pot: 30,
    stack: 300,
    committed: 0,
    currentBet: 0,
    minRaiseTo: 2,
    maxRaiseTo: 300,
    potType: 'srp',
    wasAggressor: false,
    betPreviousStreet: false,
    facingPreviousAggressor: false,
    checkedAround: false,
    prevStreetCheckedThrough: false,
    board: BOARD,
    spr: 10,
    bb,
    legal: {
      canFold: false, canCheck: true, canCall: false, callAmount: 0,
      canBet: true, canRaise: false, minRaiseTo: 2, maxRaiseTo: 300, raiseIsAllin: false,
    },
    ...overrides,
  }
}

function facingBetNode(overrides: Partial<DecisionNode> = {}): DecisionNode {
  return flopNode({
    facingBet: 15,
    pot: 45,
    currentBet: 15,
    minRaiseTo: 30,
    inPosition: false,
    legal: {
      canFold: true, canCheck: false, canCall: true, callAmount: 15,
      canBet: false, canRaise: true, minRaiseTo: 30, maxRaiseTo: 300, raiseIsAllin: false,
    },
    ...overrides,
  })
}

const live = (board: readonly Card[]) => {
  const dead = new Set(board)
  const out: number[] = []
  for (let ci = 0; ci < NUM_COMBOS; ci++) if (!dead.has(COMBO_HI[ci]!) && !dead.has(COMBO_LO[ci]!)) out.push(ci)
  return out
}

/** Aggression frequency by bucket, over every live combo. */
function aggressionByBucket(p: Profile, node: DecisionNode): Record<Bucket, { agg: number; n: number }> {
  const analysis = analyseBoard(node.board)
  const ctx = makeContext(node, p, 'steady')
  const out = {} as Record<Bucket, { agg: number; n: number }>
  for (const ci of live(node.board)) {
    const b = bucketOf(analysis, ci)
    out[b] ??= { agg: 0, n: 0 }
    out[b].agg += aggressionProb(actionDistribution(ci, ctx))
    out[b].n += 1
  }
  return out
}

const rate = (r: Record<Bucket, { agg: number; n: number }>, buckets: Bucket[]) => {
  let a = 0
  let n = 0
  for (const b of buckets) {
    if (!r[b]) continue
    a += r[b].agg
    n += r[b].n
  }
  return n > 0 ? a / n : 0
}

/** Share of all aggression that comes from the given buckets. */
const shareOf = (r: Record<Bucket, { agg: number; n: number }>, buckets: Bucket[]) => {
  let inside = 0
  let total = 0
  for (const [b, v] of Object.entries(r) as [Bucket, { agg: number }][]) {
    total += v.agg
    if (buckets.includes(b)) inside += v.agg
  }
  return total > 0 ? inside / total : 0
}

const WEAK: Bucket[] = ['air', 'weakDraw']
const STRONG: Bucket[] = ['twoPairPlus', 'nuts']

describe('traits move the frequencies they claim to', () => {
  const base = makeProfile('TAG', 11)

  it('stabber bets air far more once everyone has checked to them, and only then', () => {
    const p = withTraits(base, ['stabber'])
    const checked = rate(aggressionByBucket(p, flopNode({ checkedAround: true })), WEAK)
    const notChecked = rate(aggressionByBucket(p, flopNode({ checkedAround: false })), WEAK)
    const baseChecked = rate(aggressionByBucket(base, flopNode({ checkedAround: true })), WEAK)
    expect(checked).toBeGreaterThan(0.6)
    expect(checked).toBeGreaterThan(baseChecked * 2)
    expect(notChecked).toBeCloseTo(rate(aggressionByBucket(base, flopNode()), WEAK), 6)
  })

  it('fit or fold almost never bets without a hand', () => {
    const p = withTraits(makeProfile('LAG', 3), ['fitOrFold'])
    const r = aggressionByBucket(p, flopNode())
    expect(rate(r, WEAK)).toBeLessThan(0.01)
    expect(shareOf(r, WEAK)).toBeLessThan(0.05)
  })

  it('raises-the-nuts puts no bluffs in its raises and concentrates them at the top', () => {
    const lag = makeProfile('LAG', 5)
    const p = withTraits(lag, ['raisesNearNuts'])
    const before = aggressionByBucket(lag, facingBetNode({ inPosition: true }))
    const after = aggressionByBucket(p, facingBetNode({ inPosition: true }))
    expect(rate(after, WEAK)).toBe(0)
    expect(shareOf(after, STRONG)).toBeGreaterThan(shareOf(before, STRONG))
  })

  it('trapper checks more of its monsters and check-raises more of them', () => {
    const p = withTraits(base, ['trapper'])
    const betBase = rate(aggressionByBucket(base, flopNode()), STRONG)
    const betTrap = rate(aggressionByBucket(p, flopNode()), STRONG)
    expect(betTrap).toBeLessThan(betBase)
    const xrBase = rate(aggressionByBucket(base, facingBetNode()), STRONG)
    const xrTrap = rate(aggressionByBucket(p, facingBetNode()), STRONG)
    expect(xrTrap).toBeGreaterThan(xrBase * 1.5)
    expect(shareOf(aggressionByBucket(p, facingBetNode()), WEAK)).toBeLessThan(0.1)
  })

  it('leaves distributions proper for every trait on every archetype', () => {
    for (const a of ARCHETYPES) {
      for (const id of TRAIT_IDS) {
        const p = withTraits(makeProfile(a, 21), [id])
        for (const node of [flopNode(), flopNode({ checkedAround: true }), facingBetNode()]) {
          const ctx = makeContext(node, p, 'tilted')
          for (const ci of live(node.board).filter((_, i) => i % 23 === 0)) {
            const d = actionDistribution(ci, ctx)
            expect(d.fold + d.check + d.call + aggressionProb(d)).toBeCloseTo(1, 6)
          }
        }
      }
    }
  })
})

describe('dealing traits', () => {
  it('records traits on the profile and does not alias the source', () => {
    const base = makeProfile('TP', 8)
    const p = withTraits(base, ['trapper', 'sizeTell'])
    expect(p.traits).toEqual(['trapper', 'sizeTell'])
    expect(base.traits).toBeUndefined()
    expect(base.postflop.flop.slowplay).not.toBe(p.postflop.flop.slowplay)
  })

  it('skips conflicting and inappropriate traits', () => {
    expect(withTraits(makeProfile('TAG', 1), ['fitOrFold', 'stabber']).traits).toEqual(['fitOrFold'])
    expect(withTraits(makeProfile('MANIAC', 1), ['fitOrFold']).traits ?? []).toEqual([])
  })

  it('never deals a contradictory pair, across many opponents', () => {
    const rng = makeRng(99)
    const counts = [0, 0, 0]
    for (let i = 0; i < 400; i++) {
      const a: Archetype = ARCHETYPES[i % ARCHETYPES.length]!
      const p = dealTraits(makeProfile(a, i), rng)
      const ids = (p.traits ?? []) as (keyof typeof TRAITS)[]
      counts[ids.length]!++
      for (const id of ids) {
        expect(TRAITS[id].notFor).not.toContain(a)
        for (const other of ids) expect(TRAITS[id].conflictsWith).not.toContain(other)
      }
    }
    // Some opponents have no tell at all, and some have two.
    expect(counts[0]).toBeGreaterThan(40)
    expect(counts[2]).toBeGreaterThan(40)
  })
})

describe('checked-around node flag', () => {
  const CONFIG: TableConfig = { seats: 6, sb: 1, bb: 2, minBuyIn: 40, maxBuyIn: 500 }

  it('is set only once someone has checked and nobody has bet on this street', () => {
    const seats = Array.from({ length: 6 }, (_, i) => ({
      playerId: `p${i}`,
      stack: 200,
      isHero: i === 0,
      sittingOut: i >= 3,
    }))
    // Three-handed, button on seat 0: seat 1 SB, seat 2 BB.
    let { state } = createHand({ handId: 'h', seed: 3, config: CONFIG, seats, buttonSeat: 0, revealAll: true })
    // Preflop: button limps, small blind completes, big blind checks.
    state = applyAction(state, call()).state
    state = applyAction(state, call()).state
    state = applyAction(state, check()).state
    expect(state.street).toBe('flop')

    const first = buildNode(state)
    expect(first.checkedAround).toBe(false)
    expect(first.prevStreetCheckedThrough).toBe(false)

    state = applyAction(state, check()).state
    state = applyAction(state, check()).state
    const last = buildNode(state)
    expect(last.checkedAround).toBe(true)

    // Checked through: on the turn, the flop counts as checked through.
    state = applyAction(state, check()).state
    expect(state.street).toBe('turn')
    expect(buildNode(state).prevStreetCheckedThrough).toBe(true)
  })
})

describe('the assume-nothing population read', () => {
  it('starts at the prior and moves away from the station after a preflop raise', () => {
    const pop = new PopulationTrackers([3], parseCards('2c3d'))
    const prior = pop.posterior(3)!
    for (const a of ARCHETYPES) expect(prior[a]).toBeCloseTo(POPULATION_PRIOR[a], 6)

    const node: DecisionNode = {
      ...flopNode(),
      street: 'preflop',
      position: 'UTG',
      posGroup: 'EP',
      inPosition: false,
      playersInHand: 6,
      raisesBefore: 0,
      callersAfterRaise: 0,
      facingBet: 2,
      pot: 3,
      currentBet: 2,
      minRaiseTo: 4,
      potType: 'limped',
      board: [],
      legal: {
        canFold: true, canCheck: false, canCall: true, callAmount: 2,
        canBet: false, canRaise: true, minRaiseTo: 4, maxRaiseTo: 300, raiseIsAllin: false,
      },
    }
    pop.observe(3, { type: 'raise', to: 6 }, node, 'steady', 1)
    const post = pop.posterior(3)!
    const total = ARCHETYPES.reduce((s, a) => s + post[a], 0)
    expect(total).toBeCloseTo(1, 6)
    expect(post.LP).toBeLessThan(POPULATION_PRIOR.LP)
    const w = pop.weights(3)!
    let s = 0
    for (let i = 0; i < w.length; i++) s += w[i]!
    expect(s).toBeCloseTo(1, 4)
  })
})
