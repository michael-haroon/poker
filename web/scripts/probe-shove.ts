/**
 * How often does the scorer's best play come out as an all-in?
 *
 * A trainer that keeps recommending twelve-times-pot overshoves is teaching a
 * leak, so this is a health check on the fold model rather than on the arithmetic.
 */
import { Session } from '../src/game/session'
import { makeLineup, DEFAULT_LINEUP } from '../src/bots/jitter'
import { scoreDecision } from '../src/scoring/action-ev'
import { seatAt, type TableConfig } from '../src/engine/state/types'
import { formatCards } from '../src/engine/cards'
import { actionDistribution, makeContext } from '../src/bots/decide'
import { buildNode } from '../src/bots/node'
import { applyAction } from '../src/engine/state/hand'
import { NUM_COMBOS } from '../src/engine/hand-classes'
import { comboCount } from '../src/engine/range'

const CONFIG: TableConfig = { seats: 9, sb: 1, bb: 2, minBuyIn: 100, maxBuyIn: 600 }
const s = new Session(
  { config: CONFIG, heroSeat: 0, heroBuyIn: 300, gearFrequency: 'off', seed: 101, watchFoldedHands: true },
  makeLineup(DEFAULT_LINEUP, 101),
)

let sampled = 0
let shoveBest = 0
const folds: number[] = []
const ratios: number[] = []
const examples: string[] = []
const byEquity: { eq: number; kind: string }[] = []

for (let i = 0; i < 4000 && sampled < 200; i++) {
  const c = s.startHand()
  if (!c.fastForwardTo('flop')) continue
  if (!c.heroToAct) continue
  const villains = c.villainModels()
  if (villains.length === 0) continue
  const scored = scoreDecision(c.state, villains, null, { trials: 4000 })
  sampled++
  const hero = seatAt(c.state, 0)
  const maxTo = hero.committed + hero.stack
  const best = scored.best
  if (best.foldEquity !== null) folds.push(best.foldEquity)
  {
    // Label the recommendation by what a player would call it.
    const hero2 = seatAt(c.state, 0)
    let kind: string = best.action.type
    if ((best.action.type === 'bet' || best.action.type === 'raise') && best.action.to !== undefined) {
      const r = (best.action.to - hero2.committed) / Math.max(1, c.state.pot)
      kind = r >= 1.2 ? 'overbet' : r >= 0.6 ? 'big bet' : 'small bet'
    }
    // Equity against the continuing range is only defined for aggressive lines;
    // fall back to the passive line's equity so every decision is placed.
    const eqRow = best.equity ?? scored.actions.find((a) => a.equity !== null)?.equity ?? 0
    byEquity.push({ eq: eqRow, kind })
  }
  if ((best.action.type === 'bet' || best.action.type === 'raise') && best.action.to !== undefined) {
    const ratio = (best.action.to - hero.committed) / Math.max(1, c.state.pot)
    ratios.push(ratio)
    if (best.action.to >= maxTo * 0.95) {
      shoveBest++
      if (examples.length < 3 && ratio > 8) {
        // Per-villain response to the shove, which is what the aggregate hides.
        const afterBet = applyAction(c.state, { type: 'raise', to: best.action.to }).state
        const perVillain = villains.map((v) => {
          const hypo = { ...afterBet, actingSeat: v.seatIndex }
          const node = buildNode(hypo, v.seatIndex)
          const ctx = makeContext(node, v.profile, v.mode)
          let foldW = 0
          let total = 0
          for (let ci = 0; ci < NUM_COMBOS; ci++) {
            const w = v.range[ci]!
            if (w <= 0) continue
            total += w
            foldW += w * actionDistribution(ci, ctx).fold
          }
          return `${v.profile.archetype} folds ${total > 0 ? ((foldW / total) * 100).toFixed(0) : '?'}% (range ${comboCount(v.range).toFixed(0)} combos)`
        })
        examples.push(
          `hero ${formatCards(seatAt(c.state, 0).holeCards!)} on ${formatCards(c.state.board)}\n` +
            `      all in $${best.action.to} into $${c.state.pot} (${ratio.toFixed(1)}x), EV $${best.ev.toFixed(0)}, ` +
            `hero equity ${((best.equity ?? 0) * 100).toFixed(0)}%, all fold ${((best.foldEquity ?? 0) * 100).toFixed(0)}%\n` +
            `      ${perVillain.join('; ')}`,
        )
      }
    }
  }
}

// Does the recommendation actually vary with how good hero's hand is? "Bet the
// maximum every time" would be degenerate advice however sound the arithmetic.
console.log('\nbest action by hero equity against the continuing range:')
const bands: { lo: number; hi: number; label: string }[] = [
  { lo: 0, hi: 0.35, label: 'weak (under 35%)' },
  { lo: 0.35, hi: 0.55, label: 'marginal (35-55%)' },
  { lo: 0.55, hi: 0.75, label: 'good (55-75%)' },
  { lo: 0.75, hi: 1.01, label: 'strong (over 75%)' },
]
for (const b of bands) {
  const rows = byEquity.filter((r) => r.eq >= b.lo && r.eq < b.hi)
  if (rows.length === 0) continue
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1)
  const parts = [...counts.entries()].sort((a, c) => c[1] - a[1]).map(([k, v]) => `${k} ${v}`)
  console.log(`  ${b.label.padEnd(20)} n=${String(rows.length).padStart(3)}  ${parts.join(', ')}`)
}

const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]! : 0)
console.log(`sampled ${sampled} flop decisions`)
console.log(`best play was an all-in: ${shoveBest} (${((shoveBest / sampled) * 100).toFixed(0)}%)`)
console.log(`best bet as a multiple of the pot: median ${median(ratios).toFixed(2)}x, max ${Math.max(...ratios, 0).toFixed(1)}x`)
console.log(`fold equity the best bet earns: median ${(median(folds) * 100).toFixed(0)}%`)
if (examples.length) console.log('overshove examples:\n  ' + examples.join('\n  '))
