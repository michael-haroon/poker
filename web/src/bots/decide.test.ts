import { describe, it, expect } from 'vitest'
import { NUM_COMBOS, comboIndex, classIndexOf, COMBOS_OF_CLASS } from '../engine/hand-classes'
import { parseCards, type Card } from '../engine/cards'
import { makeRng } from '../engine/rng'
import type { PosGroup } from '../engine/positions'
import {
  actionDistribution,
  aggressionProb,
  effectivePfr,
  effectiveVpip,
  makeContext,
  probabilityOf,
  sampleAction,
} from './decide'
import { makeProfile } from './jitter'
import type { DecisionNode } from './node'
import { ARCHETYPES, type Archetype } from './profile'
import { RangeTracker } from './range-tracker'
import { comboCount } from '../engine/range'
import { bucketOf, analyseBoard } from '../engine/board'
import { equityVsRange } from '../engine/equity'

function preflopNode(posGroup: PosGroup, overrides: Partial<DecisionNode> = {}): DecisionNode {
  const bb = 2
  return {
    street: 'preflop',
    position: posGroup === 'EP' ? 'UTG' : posGroup === 'MP' ? 'HJ' : posGroup === 'LP' ? 'CO' : posGroup,
    posGroup,
    inPosition: false,
    playersInHand: 9,
    limpers: 0,
    raisesBefore: 0,
    callersAfterRaise: 0,
    facingBet: bb,
    pot: 3,
    stack: 400,
    committed: 0,
    currentBet: bb,
    minRaiseTo: 4,
    maxRaiseTo: 400,
    potType: 'limped',
    wasAggressor: false,
    betPreviousStreet: false,
    facingPreviousAggressor: false, checkedAround: false, prevStreetCheckedThrough: false,
    board: [],
    spr: Infinity,
    bb,
    legal: {
      canFold: true, canCheck: false, canCall: true, callAmount: bb,
      canBet: false, canRaise: true, minRaiseTo: 4, maxRaiseTo: 400, raiseIsAllin: false,
    },
    ...overrides,
  }
}

function postflopNode(board: readonly Card[], overrides: Partial<DecisionNode> = {}): DecisionNode {
  const bb = 2
  return {
    street: board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river',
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
    facingPreviousAggressor: false, checkedAround: false, prevStreetCheckedThrough: false,
    board,
    spr: 10,
    bb,
    legal: {
      canFold: false, canCheck: true, canCall: false, callAmount: 0,
      canBet: true, canRaise: false, minRaiseTo: 2, maxRaiseTo: 300, raiseIsAllin: false,
    },
    ...overrides,
  }
}

describe('action distributions are proper probability distributions', () => {
  it('sums to 1 for every combo, archetype, position and street', () => {
    const boards = [[], parseCards('Kh7d2c'), parseCards('9s8s7s2h'), parseCards('AhKd9c4s2h')]
    for (const a of ARCHETYPES) {
      const p = makeProfile(a, 77)
      for (const board of boards) {
        const node = board.length === 0 ? preflopNode('LP') : postflopNode(board)
        const ctx = makeContext(node, p, 'steady')
        for (let ci = 0; ci < NUM_COMBOS; ci += 37) {
          const d = actionDistribution(ci, ctx)
          const total = d.fold + d.check + d.call + aggressionProb(d)
          expect(total).toBeCloseTo(1, 6)
          expect(d.fold).toBeGreaterThanOrEqual(0)
          expect(d.check).toBeGreaterThanOrEqual(0)
          expect(d.call).toBeGreaterThanOrEqual(0)
          for (const b of d.bets) expect(b.p).toBeGreaterThanOrEqual(0)
        }
      }
    }
  })

  it('never proposes an illegal action', () => {
    const p = makeProfile('TAG', 9)
    // Facing a bet with no chips to raise: fold or call only.
    const node = postflopNode(parseCards('Kh7d2c'), {
      facingBet: 20,
      currentBet: 20,
      stack: 15,
      maxRaiseTo: 15,
      legal: {
        canFold: true, canCheck: false, canCall: true, callAmount: 15,
        canBet: false, canRaise: false, minRaiseTo: 40, maxRaiseTo: 15, raiseIsAllin: false,
      },
    })
    const ctx = makeContext(node, p, 'steady')
    for (let ci = 0; ci < NUM_COMBOS; ci += 11) {
      const d = actionDistribution(ci, ctx)
      expect(d.bets).toHaveLength(0)
      expect(d.check).toBe(0)
      expect(d.fold + d.call).toBeCloseTo(1, 6)
    }
  })

  it('bet targets are always legal and deduplicated', () => {
    for (const a of ARCHETYPES) {
      const p = makeProfile(a, 5)
      const node = postflopNode(parseCards('Kh7d2c'))
      const ctx = makeContext(node, p, 'steady')
      for (let ci = 0; ci < NUM_COMBOS; ci += 23) {
        const d = actionDistribution(ci, ctx)
        const seen = new Set<number>()
        for (const b of d.bets) {
          expect(b.to).toBeGreaterThanOrEqual(node.minRaiseTo)
          expect(b.to).toBeLessThanOrEqual(node.maxRaiseTo)
          expect(seen.has(b.to)).toBe(false)
          seen.add(b.to)
        }
      }
    }
  })
})

describe('realised frequencies match profile parameters', () => {
  // The ground truth the user is scored against is the profile label. If a
  // profile says 5% and the bot plays 9%, the label is a lie.
  it('entry and raise-first widths integrate to the effective parameters', () => {
    const groups: PosGroup[] = ['EP', 'MP', 'LP', 'SB', 'BB']
    for (const a of ARCHETYPES) {
      const p = makeProfile(a, 4242, { spread: 0 })
      for (const g of groups) {
        const ctx = makeContext(preflopNode(g), p, 'steady')
        let enter = 0
        let raise = 0
        for (let ci = 0; ci < NUM_COMBOS; ci++) {
          const d = actionDistribution(ci, ctx)
          const agg = aggressionProb(d)
          enter += d.call + agg
          raise += agg
        }
        enter /= NUM_COMBOS
        raise /= NUM_COMBOS
        expect(Math.abs(enter - effectiveVpip(p, g)), `${a} ${g} entry`).toBeLessThan(0.005)
        expect(Math.abs(raise - effectivePfr(p, g)), `${a} ${g} raise`).toBeLessThan(0.005)
      }
    }
  })

  it('isolation raising never exceeds the entry range', () => {
    for (const a of ARCHETYPES) {
      const p = makeProfile(a, 31, { spread: 0 })
      for (const limpers of [1, 2, 3, 4]) {
        const ctx = makeContext(preflopNode('LP', { limpers, pot: 3 + 2 * limpers }), p, 'steady')
        let enter = 0
        let raise = 0
        for (let ci = 0; ci < NUM_COMBOS; ci++) {
          const d = actionDistribution(ci, ctx)
          const agg = aggressionProb(d)
          enter += d.call + agg
          raise += agg
        }
        expect(raise, `${a} with ${limpers} limpers`).toBeLessThanOrEqual(enter + 1e-6)
      }
    }
  })
})

describe('archetypes are behaviourally distinct in the ways the playbook names', () => {
  const profiles = Object.fromEntries(
    ARCHETYPES.map((a) => [a, makeProfile(a, 1234, { spread: 0 })]),
  ) as Record<Archetype, ReturnType<typeof makeProfile>>

  function foldRate(a: Archetype, board: string, facing: number, pot: number): number {
    const p = profiles[a]
    const b = parseCards(board)
    const node = postflopNode(b, {
      facingBet: facing,
      currentBet: facing,
      pot,
      inPosition: true,
      legal: {
        canFold: true, canCheck: false, canCall: true, callAmount: facing,
        canBet: false, canRaise: true, minRaiseTo: facing * 2, maxRaiseTo: 300, raiseIsAllin: false,
      },
    })
    const ctx = makeContext(node, p, 'steady')
    let fold = 0
    let n = 0
    for (let ci = 0; ci < NUM_COMBOS; ci++) {
      if (ctx.analysis!.blocked[ci]) continue
      fold += actionDistribution(ci, ctx).fold
      n++
    }
    return fold / n
  }

  it('a station folds far less to a flop bet than a rock does', () => {
    const station = foldRate('LP', 'Kh7d2c', 20, 40)
    const rock = foldRate('TP', 'Kh7d2c', 20, 40)
    expect(station).toBeLessThan(rock * 0.7)
  })

  it('a maniac folds less than a competent loose-aggressive player', () => {
    expect(foldRate('MANIAC', 'Kh7d2c', 20, 40)).toBeLessThan(foldRate('LAG', 'Kh7d2c', 20, 40))
  })

  it('price-blind players barely change their folding when the bet doubles', () => {
    const stationSmall = foldRate('LP', 'Kh7d2c', 10, 40)
    const stationBig = foldRate('LP', 'Kh7d2c', 40, 40)
    const regSmall = foldRate('TAG', 'Kh7d2c', 10, 40)
    const regBig = foldRate('TAG', 'Kh7d2c', 40, 40)
    expect(stationBig - stationSmall).toBeLessThan(regBig - regSmall)
  })

  it('a passive player who raises has a big hand, an aggressive one may not', () => {
    // The playbook's rule: passive players do not bluff-raise, so when one raises
    // you believe them. Bucket counts alone cannot deliver this, because K-7-2
    // has 120 top-pair and 174 middle-pair combos against 36 strong ones.
    const shares = (a: Archetype) => {
      const p = profiles[a]
      const board = parseCards('Kh7d2c')
      const node = postflopNode(board, {
        facingBet: 20, currentBet: 20, pot: 40, inPosition: false,
        legal: { canFold: true, canCheck: false, canCall: true, callAmount: 20, canBet: false, canRaise: true, minRaiseTo: 40, maxRaiseTo: 300, raiseIsAllin: false },
      })
      const ctx = makeContext(node, p, 'steady')
      const analysis = ctx.analysis!
      let strong = 0
      let marginal = 0
      let total = 0
      for (let ci = 0; ci < NUM_COMBOS; ci++) {
        if (analysis.blocked[ci]) continue
        const agg = aggressionProb(actionDistribution(ci, ctx))
        const b = bucketOf(analysis, ci)
        if (b === 'nuts' || b === 'twoPairPlus' || b === 'overpair') strong += agg
        if (b === 'midPair' || b === 'weakPair') marginal += agg
        total += agg
      }
      return { strong: strong / total, marginal: marginal / total }
    }
    const rock = shares('TP')
    expect(rock.strong).toBeGreaterThan(0.6)
    expect(rock.marginal).toBeLessThan(0.1)
    // The maniac's raising range is nothing like as concentrated.
    expect(shares('MANIAC').strong).toBeLessThan(rock.strong)
  })

  it('top-pair raising weight is ordered by kicker', () => {
    const p = profiles.TAG
    const board = parseCards('Kh7d2c')
    const node = postflopNode(board, {
      facingBet: 20, currentBet: 20, pot: 40, inPosition: false,
      legal: { canFold: true, canCheck: false, canCall: true, callAmount: 20, canBet: false, canRaise: true, minRaiseTo: 40, maxRaiseTo: 300, raiseIsAllin: false },
    })
    const ctx = makeContext(node, p, 'steady')
    const weightOf = (name: string) => {
      let w = 0
      for (const ci of COMBOS_OF_CLASS[classIndexOf(name)]!) {
        if (ctx.analysis!.blocked[ci]) continue
        w += aggressionProb(actionDistribution(ci, ctx))
      }
      return w / Math.max(1, COMBOS_OF_CLASS[classIndexOf(name)]!.length)
    }
    expect(weightOf('AKo')).toBeGreaterThan(weightOf('KQo'))
    expect(weightOf('KQo')).toBeGreaterThan(weightOf('K8o'))
  })

  it('a marginal hand has almost no equity against a rock check-raise', () => {
    // The emergent property the app trains: when the rock raises, T6s is dead.
    // Section 5 of the session review quotes 29% here, but that is its preflop
    // figure: against the same range on this board the true number is 2.7%, which
    // is what its own sentence "your T6s beats zero of them" implies.
    const hero = parseCards('Ts6h') as [Card, Card]
    const board = parseCards('Kh7d2c')
    const node = postflopNode(board, {
      facingBet: 20, currentBet: 20, pot: 40, inPosition: false,
      legal: { canFold: true, canCheck: false, canCall: true, callAmount: 20, canBet: false, canRaise: true, minRaiseTo: 40, maxRaiseTo: 300, raiseIsAllin: false },
    })
    const equityVsRaiseRange = (a: Archetype) => {
      const p = profiles[a]
      const ctx = makeContext(node, p, 'steady')
      const monster = comboIndex(...(parseCards('KsKd') as [Card, Card]))
      const size = actionDistribution(monster, ctx).bets[0]?.to ?? 60
      const t = new RangeTracker(3, p, hero)
      t.onBoard(board)
      t.observe({ type: 'raise', to: size }, node, 'steady', 0)
      return equityVsRange(hero, t.weights, board).equity
    }
    const vsRock = equityVsRaiseRange('TP')
    expect(vsRock).toBeLessThan(0.15)
    // Against a loose-aggressive raiser the same hand is worth meaningfully more,
    // because their raising range contains hands T6s can actually beat.
    expect(equityVsRaiseRange('LAG')).toBeGreaterThan(vsRock)
  })

  it('a station almost never bluffs when checked to with air', () => {
    const p = profiles.LP
    const board = parseCards('Kh7d2c')
    const ctx = makeContext(postflopNode(board), p, 'steady')
    const analysis = ctx.analysis!
    let airBet = 0
    let airN = 0
    for (let ci = 0; ci < NUM_COMBOS; ci++) {
      if (analysis.blocked[ci]) continue
      if (bucketOf(analysis, ci) !== 'air') continue
      airBet += aggressionProb(actionDistribution(ci, ctx))
      airN++
    }
    expect(airBet / airN).toBeLessThan(0.05)
  })
})

describe('mode multipliers shift behaviour in the right direction', () => {
  it('tilt makes a player looser and more aggressive', () => {
    const p = makeProfile('TAG', 8, { spread: 0 })
    const measure = (mode: 'steady' | 'tilted') => {
      const ctx = makeContext(preflopNode('EP'), p, mode)
      let enter = 0
      let raise = 0
      for (let ci = 0; ci < NUM_COMBOS; ci++) {
        const d = actionDistribution(ci, ctx)
        enter += d.call + aggressionProb(d)
        raise += aggressionProb(d)
      }
      return { enter: enter / NUM_COMBOS, raise: raise / NUM_COMBOS }
    }
    const steady = measure('steady')
    const tilted = measure('tilted')
    expect(tilted.enter).toBeGreaterThan(steady.enter)
    expect(tilted.raise).toBeGreaterThan(steady.raise)
  })

  it('tightening makes a player fold more to a bet', () => {
    const p = makeProfile('LAG', 8, { spread: 0 })
    const board = parseCards('Kh7d2c')
    const node = postflopNode(board, {
      facingBet: 20, currentBet: 20, pot: 40,
      legal: { canFold: true, canCheck: false, canCall: true, callAmount: 20, canBet: false, canRaise: true, minRaiseTo: 40, maxRaiseTo: 300, raiseIsAllin: false },
    })
    const fold = (mode: 'steady' | 'tightened') => {
      const ctx = makeContext(node, p, mode)
      let f = 0
      let n = 0
      for (let ci = 0; ci < NUM_COMBOS; ci++) {
        if (ctx.analysis!.blocked[ci]) continue
        f += actionDistribution(ci, ctx).fold
        n++
      }
      return f / n
    }
    expect(fold('tightened')).toBeGreaterThan(fold('steady'))
  })
})

describe('sampling matches the distribution it was drawn from', () => {
  // This is the property that makes the range tracker correct. If sampled play
  // and the stated distribution diverge, every range the app reports is wrong.
  it('sampled action frequencies converge to the distribution', () => {
    const p = makeProfile('LAG', 3, { spread: 0 })
    const node = preflopNode('LP', { raisesBefore: 1, currentBet: 6, facingBet: 6, pot: 9, minRaiseTo: 12,
      legal: { canFold: true, canCheck: false, canCall: true, callAmount: 6, canBet: false, canRaise: true, minRaiseTo: 12, maxRaiseTo: 400, raiseIsAllin: false } })
    const ctx = makeContext(node, p, 'steady')
    const rng = makeRng(555)
    const combos = [
      comboIndex(...(parseCards('AsAh') as [Card, Card])),
      comboIndex(...(parseCards('AsKs') as [Card, Card])),
      comboIndex(...(parseCards('9h8d') as [Card, Card])),
      comboIndex(...(parseCards('7c2d') as [Card, Card])),
    ]
    for (const ci of combos) {
      const dist = actionDistribution(ci, ctx)
      const N = 40_000
      const counts = { fold: 0, check: 0, call: 0, raise: 0 }
      for (let i = 0; i < N; i++) {
        const a = sampleAction(dist, rng.next())
        if (a.type === 'fold') counts.fold++
        else if (a.type === 'check') counts.check++
        else if (a.type === 'call') counts.call++
        else counts.raise++
      }
      expect(Math.abs(counts.fold / N - dist.fold)).toBeLessThan(0.01)
      expect(Math.abs(counts.call / N - dist.call)).toBeLessThan(0.01)
      expect(Math.abs(counts.raise / N - aggressionProb(dist))).toBeLessThan(0.01)
    }
  })

  it('probabilityOf agrees with the sampled size distribution', () => {
    const p = makeProfile('TAG', 12, { spread: 0 })
    const ctx = makeContext(postflopNode(parseCards('Kh7d2c')), p, 'steady')
    const ci = comboIndex(...(parseCards('KsQs') as [Card, Card]))
    const dist = actionDistribution(ci, ctx)
    const rng = makeRng(99)
    const N = 60_000
    const sizeCounts = new Map<number, number>()
    for (let i = 0; i < N; i++) {
      const a = sampleAction(dist, rng.next())
      if (a.type === 'bet' || a.type === 'raise') {
        sizeCounts.set(a.to!, (sizeCounts.get(a.to!) ?? 0) + 1)
      }
    }
    for (const b of dist.bets) {
      const observed = (sizeCounts.get(b.to) ?? 0) / N
      expect(Math.abs(observed - b.p), `size ${b.to}`).toBeLessThan(0.01)
      expect(probabilityOf(dist, { type: 'raise', to: b.to })).toBeCloseTo(b.p, 10)
    }
  })
})

describe('the range tracker narrows the way Bayes says it should', () => {
  it('starts as every combo hero cannot see', () => {
    const p = makeProfile('TAG', 1)
    const hero = parseCards('AsKd')
    const t = new RangeTracker(3, p, hero)
    // 1326 minus the 51 + 50 combos using either of hero's two cards.
    expect(t.comboCount).toBe(1326 - 51 - 50)
  })

  it('narrows to a strong range when a rock raises preflop', () => {
    const p = makeProfile('TP', 2, { spread: 0 })
    const t = new RangeTracker(3, p, parseCards('7h2d'))
    const before = t.comboCount
    const node = preflopNode('EP')
    t.observe({ type: 'raise', to: 8 }, node, 'steady', 0)
    expect(t.comboCount).toBeLessThan(before * 0.1)
    const r = t.asClassRange()
    // A rock's opening raise is pairs and big cards, not small suited junk.
    expect(r[classIndexOf('AA')]!).toBeGreaterThan(0.5)
    expect(r[classIndexOf('KK')]!).toBeGreaterThan(0.5)
    expect(r[classIndexOf('72o')]!).toBeLessThan(0.02)
    expect(r[classIndexOf('54s')]!).toBeLessThan(0.1)
  })

  it('a station limp keeps a wide range', () => {
    const p = makeProfile('LP', 2, { spread: 0 })
    const t = new RangeTracker(3, p, parseCards('AsKd'))
    t.observe({ type: 'call' }, preflopNode('MP'), 'steady', 0)
    // Wide: about half the deck, and it must still contain junk suited hands.
    expect(t.comboCount).toBeGreaterThan(300)
    const r = t.asClassRange()
    expect(r[classIndexOf('T6s')]!).toBeGreaterThan(0.2)
  })

  it('a fold is information too', () => {
    const p = makeProfile('TAG', 2, { spread: 0 })
    const t = new RangeTracker(3, p, parseCards('AsKd'))
    t.observe({ type: 'fold' }, preflopNode('EP'), 'steady', 0)
    const r = t.asClassRange()
    // A reg does not fold aces under the gun, but folds 72o every time.
    expect(r[classIndexOf('AA')]!).toBeLessThan(0.05)
    expect(r[classIndexOf('72o')]!).toBeGreaterThan(0.9)
  })

  it('board cards remove combos', () => {
    const p = makeProfile('LP', 2)
    const t = new RangeTracker(3, p, parseCards('AsKd'))
    const before = t.comboCount
    t.onBoard(parseCards('Kh7d2c'))
    expect(t.comboCount).toBeLessThan(before)
    const r = t.asClassRange()
    // Two kings are gone, so KK is down to one combo out of six.
    expect(r[classIndexOf('KK')]!).toBeGreaterThan(0)
  })

  it('records a snapshot per observation', () => {
    const p = makeProfile('TAG', 2)
    const t = new RangeTracker(3, p, parseCards('AsKd'))
    t.observe({ type: 'raise', to: 6 }, preflopNode('LP'), 'steady', 0)
    t.onBoard(parseCards('Kh7d2c'))
    t.observe({ type: 'bet', to: 20 }, postflopNode(parseCards('Kh7d2c'), { wasAggressor: true }), 'steady', 1)
    expect(t.snapshots).toHaveLength(3) // initial plus two actions
    expect(t.snapshots[0]!.nodeId).toBe(-1)
    expect(t.latest().combos).toBeGreaterThan(0)
    for (const s of t.snapshots) expect(s.weights).toHaveLength(169)
  })

  it('never empties the range', () => {
    const rng = makeRng(7)
    for (const a of ARCHETYPES) {
      const p = makeProfile(a, 44)
      const t = new RangeTracker(3, p, parseCards('AsKd'))
      // Hammer it with a long, aggressive, unlikely line.
      t.observe({ type: 'raise', to: 8 }, preflopNode('EP'), 'steady', 0)
      t.onBoard(parseCards('Kh7d2c'))
      t.observe({ type: 'bet', to: 30 }, postflopNode(parseCards('Kh7d2c'), { wasAggressor: true }), 'steady', 1)
      t.onBoard(parseCards('Kh7d2c9s'))
      t.observe({ type: 'bet', to: 90 }, postflopNode(parseCards('Kh7d2c9s'), { wasAggressor: true, betPreviousStreet: true, pot: 90, minRaiseTo: 2, maxRaiseTo: 270 }), 'steady', 2)
      expect(t.comboCount, a).toBeGreaterThan(0)
    }
  })
})

describe('bots respond to the size of a re-raise', () => {
  // A min-3-bet and a shove must not draw the same response. Without this the
  // scorer cannot tell a good 3-bet size from a terrible one, and every sizing
  // scores identically.
  const continueRate = (p: ReturnType<typeof makeProfile>, currentBet: number, pot: number) => {
    const facing = currentBet - 6
    const node = preflopNode('EP', {
      raisesBefore: 2,
      currentBet,
      facingBet: facing,
      pot,
      committed: 6,
      minRaiseTo: currentBet * 2,
      legal: {
        canFold: true, canCheck: false, canCall: true, callAmount: facing,
        canBet: false, canRaise: true, minRaiseTo: currentBet * 2, maxRaiseTo: 400, raiseIsAllin: false,
      },
    })
    const ctx = makeContext(node, p, 'steady')
    let cont = 0
    for (let ci = 0; ci < NUM_COMBOS; ci++) {
      const d = actionDistribution(ci, ctx)
      cont += d.call + aggressionProb(d)
    }
    return cont / NUM_COMBOS
  }

  it('the continuing range shrinks as the 3-bet grows, for price-aware players', () => {
    for (const a of ['TAG', 'LAG', 'TP'] as const) {
      const p = makeProfile(a, 17, { spread: 0 })
      const sizes: [number, number][] = [[18, 27], [40, 60], [120, 129], [260, 280]]
      const rates = sizes.map(([cb, pot]) => continueRate(p, cb, pot))
      for (let i = 1; i < rates.length; i++) {
        expect(rates[i]!, `${a} at size ${sizes[i]![0]}`).toBeLessThanOrEqual(rates[i - 1]! + 1e-9)
      }
      // The effect has to be material, not a rounding artefact: a big 3-bet must
      // cut the continuing range by a third or more.
      expect(rates[2]!, `${a} should tighten sharply`).toBeLessThan(rates[0]! * 0.67)
    }
  })

  it('a price-blind station barely notices the difference a reg reacts to', () => {
    const shrink = (a: 'LP' | 'TAG') => {
      const p = makeProfile(a, 17, { spread: 0 })
      return continueRate(p, 120, 129) / continueRate(p, 18, 27)
    }
    // Closer to 1 means less price sensitivity.
    expect(shrink('LP')).toBeGreaterThan(shrink('TAG'))
    expect(shrink('LP')).toBeGreaterThan(0.8)
  })
})
