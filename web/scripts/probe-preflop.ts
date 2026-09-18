/**
 * Integrates a bot's preflop action distribution over all 1326 combos at a
 * synthetic unopened node, and compares it to the profile's effective widths.
 * Isolates the decision function from everything the table does around it.
 */
import { NUM_COMBOS } from '../src/engine/hand-classes'
import { actionDistribution, aggressionProb, effectivePfr, effectiveVpip, makeContext } from '../src/bots/decide'
import { makeProfile } from '../src/bots/jitter'
import type { DecisionNode } from '../src/bots/node'
import type { Archetype } from '../src/bots/profile'
import type { PosGroup } from '../src/engine/positions'

function node(posGroup: PosGroup, opts: Partial<DecisionNode> = {}): DecisionNode {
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
    minRaiseTo: 2 * bb,
    maxRaiseTo: 400,
    potType: 'limped',
    wasAggressor: false,
    betPreviousStreet: false,
    facingPreviousAggressor: false,
    board: [],
    spr: Infinity,
    bb,
    legal: {
      canFold: true,
      canCheck: false,
      canCall: true,
      callAmount: bb,
      canBet: false,
      canRaise: true,
      minRaiseTo: 2 * bb,
      maxRaiseTo: 400,
      raiseIsAllin: false,
    },
    ...opts,
  }
}

const archetypes: Archetype[] = ['LP', 'MANIAC', 'LAG', 'TP', 'TAG']
const groups: PosGroup[] = ['EP', 'MP', 'LP', 'SB', 'BB']

console.log('\nIntegrated over all 1326 combos at a synthetic unopened node (no limpers)')
console.log('type    pos   enter/target      raise/target')
let worst = 0
for (const a of archetypes) {
  const p = makeProfile(a, 4242, { spread: 0 })
  for (const g of groups) {
    const ctx = makeContext(node(g), p, 'steady')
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
    const tv = effectiveVpip(p, g)
    const tp = effectivePfr(p, g)
    worst = Math.max(worst, Math.abs(enter - tv), Math.abs(raise - tp))
    const flag = Math.abs(enter - tv) > 0.02 || Math.abs(raise - tp) > 0.02 ? '  <-- off' : ''
    console.log(
      `${a.padEnd(7)} ${g.padEnd(4)} ${(enter * 100).toFixed(1).padStart(6)}/${(tv * 100).toFixed(1).padStart(5)}      ${(raise * 100).toFixed(1).padStart(6)}/${(tp * 100).toFixed(1).padStart(5)}${flag}`,
    )
  }
}
console.log(`\nworst absolute deviation: ${(worst * 100).toFixed(2)}pp\n`)
