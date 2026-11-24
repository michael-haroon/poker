/**
 * Is a twelve-times-pot shove really the best play, or is the model letting
 * opponents call a price nobody calls?
 *
 * Reproduces the spot the trainer recommended it in: hero holds the second nut
 * flush draw on a low flop, $25 in the middle, facing $5, with loose opponents.
 */
import { parseCards, type Card } from '../src/engine/cards'
import { equityMultiway, equityVsRange } from '../src/engine/equity'
import { blockersFrom, expandToCombos, rangeFrom, comboCount } from '../src/engine/range'
import { STATION_CALL } from '../src/engine/preset-ranges'
import { actionDistribution, aggressionProb, makeContext } from '../src/bots/decide'
import { makeProfile } from '../src/bots/jitter'
import { NUM_COMBOS } from '../src/engine/hand-classes'
import type { DecisionNode } from '../src/bots/node'
import { requiredEquity } from '../src/engine/money'

const hero = parseCards('KsJs') as [Card, Card]
const board = parseCards('7d2s5s')
const blockers = blockersFrom(hero, board)
const station = expandToCombos(rangeFrom(STATION_CALL), blockers)

console.log(`hero ${'KsJs'} on ${'7d 2s 5s'}, villain range ${comboCount(station).toFixed(0)} combos\n`)
for (const n of [1, 2, 3]) {
  const r = equityMultiway(hero, Array(n).fill(station), board, { trials: 60_000, seed: 3 })
  console.log(`  equity vs ${n} station range(s): ${(r.equity * 100).toFixed(1)}%   fair share ${(100 / (n + 1)).toFixed(1)}%`)
}

// What fold frequency does the model give a station facing each size?
function node(facing: number, pot: number): DecisionNode {
  return {
    street: 'flop', position: 'BB', posGroup: 'BB', inPosition: false, playersInHand: 4,
    limpers: 0, raisesBefore: 1, callersAfterRaise: 2, facingBet: facing, pot, stack: 320,
    committed: 5, currentBet: facing + 5, minRaiseTo: (facing + 5) * 2, maxRaiseTo: 325,
    potType: 'srp', wasAggressor: false, betPreviousStreet: false, facingPreviousAggressor: true, checkedAround: false, prevStreetCheckedThrough: false,
    board, spr: 320 / pot, bb: 2,
    legal: { canFold: true, canCheck: false, canCall: true, callAmount: facing, canBet: false, canRaise: true, minRaiseTo: (facing + 5) * 2, maxRaiseTo: 325, raiseIsAllin: false },
  }
}

for (const ARCH of ['LP', 'TP', 'TAG', 'MANIAC'] as const) {
console.log(`\nfold frequency a ${ARCH} gives, by how big the bet is relative to the pot:`)
console.log('  bet        pot   price they need    model fold%')
for (const [facing, pot] of [[8, 25], [15, 32], [25, 42], [50, 67], [100, 117], [289, 319]] as const) {
  const p = makeProfile(ARCH, 11, { spread: 0 })
  const ctx = makeContext(node(facing, pot), p, 'steady')
  let fold = 0
  let n = 0
  for (let ci = 0; ci < NUM_COMBOS; ci++) {
    if (ctx.analysis!.blocked[ci]) continue
    fold += actionDistribution(ci, ctx).fold
    n++
  }
  const needed = requiredEquity(pot, facing)
  console.log(
    `  $${String(facing).padEnd(4)} $${String(pot).padEnd(5)} ${(needed * 100).toFixed(0).padStart(6)}%` +
      `            ${((fold / n) * 100).toFixed(1).padStart(5)}%   (${(facing / (pot - facing)).toFixed(1)}x pot)`,
  )
}
}
