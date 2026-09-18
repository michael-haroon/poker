/**
 * What a rock's check-raise on K-7-2 rainbow actually contains, and what a
 * marginal hand is worth against it. Section 5 of the session review works this
 * example by hand and puts T6s at 29% equity against roughly 48 combos.
 */
import { parseCards, type Card } from '../src/engine/cards'
import { CLASS_INFO, classOfCombo, comboIndex, NUM_COMBOS } from '../src/engine/hand-classes'
import { actionDistribution, aggressionProb, makeContext } from '../src/bots/decide'
import { makeProfile } from '../src/bots/jitter'
import { RangeTracker } from '../src/bots/range-tracker'
import { equityVsRange } from '../src/engine/equity'
import { comboCount, expandToCombos, blockersFrom } from '../src/engine/range'
import type { DecisionNode } from '../src/bots/node'
import { bucketOf } from '../src/engine/board'

const board = parseCards('Kh7d2c')
const node: DecisionNode = {
  street: 'flop', position: 'CO', posGroup: 'LP', inPosition: false, playersInHand: 2,
  limpers: 0, raisesBefore: 1, callersAfterRaise: 1, facingBet: 20, pot: 40, stack: 300,
  committed: 0, currentBet: 20, minRaiseTo: 40, maxRaiseTo: 300, potType: 'srp',
  wasAggressor: false, betPreviousStreet: false, facingPreviousAggressor: true,
  board, spr: 7.5, bb: 2,
  legal: { canFold: true, canCheck: false, canCall: true, callAmount: 20, canBet: false, canRaise: true, minRaiseTo: 40, maxRaiseTo: 300, raiseIsAllin: false },
}

for (const a of ['TP', 'LP', 'TAG', 'LAG'] as const) {
  const p = makeProfile(a, 1234, { spread: 0 })
  const ctx = makeContext(node, p, 'steady')
  const analysis = ctx.analysis!

  // Top-pair combos, ranked by how much raising weight each carries.
  const topPairWeights: { name: string; w: number }[] = []
  for (let ci = 0; ci < NUM_COMBOS; ci++) {
    if (analysis.blocked[ci]) continue
    if (bucketOf(analysis, ci) !== 'topPair') continue
    const w = aggressionProb(actionDistribution(ci, ctx))
    const name = CLASS_INFO[classOfCombo(ci)]!.name
    const e = topPairWeights.find((x) => x.name === name)
    if (e) e.w += w
    else topPairWeights.push({ name, w })
  }
  topPairWeights.sort((x, y) => y.w - x.w)

  // The actual range, via the tracker: condition on having raised to $60.
  const hero = parseCards('Ts6h') as [Card, Card]
  const t = new RangeTracker(3, p, hero)
  t.onBoard(board)
  // Find the size the bot would actually use.
  const sample = actionDistribution(comboIndex(...(parseCards('KsKd') as [Card, Card])), ctx)
  const size = sample.bets[0]?.to ?? 60
  t.observe({ type: 'raise', to: size }, node, 'steady', 0)

  const villain = t.weights
  const eq = equityVsRange(hero, villain, board)
  console.log(`\n${a}: raise to $${size}, range ${comboCount(villain).toFixed(1)} combos`)
  console.log(`  top-pair weight by kicker: ${topPairWeights.slice(0, 6).map((x) => `${x.name} ${x.w.toFixed(2)}`).join(', ')}`)
  console.log(`  T6s equity against that raising range: ${(eq.equity * 100).toFixed(1)}%`)
}
