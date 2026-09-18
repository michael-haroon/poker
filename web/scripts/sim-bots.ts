/**
 * Headless bot-versus-bot simulation.
 *
 * This is the verification that the archetypes behave the way the playbook says
 * they do. A bucket-and-frequency bot can look reasonable in code and still play
 * 70% of hands when its profile says 20%, so the frequencies are measured rather
 * than assumed, and the script exits non-zero when a measured rate misses its
 * profile target.
 *
 * Run: pnpm sim [hands]
 */
import { createHand, applyAction, type SeatSetup } from '../src/engine/state/hand'
import type { HandState, TableConfig } from '../src/engine/state/types'
import { makeRng } from '../src/engine/rng'
import { posGroupOf, type PosGroup } from '../src/engine/positions'
import { decideForSeat } from '../src/bots/play'
import { makeProfile } from '../src/bots/jitter'
import { summariseProfile, ARCHETYPE_LABELS, type Archetype, type Profile } from '../src/bots/profile'
import { effectivePfr, effectiveVpip } from '../src/bots/decide'

const HANDS = Number(process.argv[2] ?? 20_000)
const CONFIG: TableConfig = { seats: 9, sb: 1, bb: 2, minBuyIn: 40, maxBuyIn: 500 }

const LINEUP: Archetype[] = ['LP', 'LP', 'LP', 'MANIAC', 'LAG', 'TP', 'TP', 'TAG', 'TAG']

interface Counters {
  handsDealt: number
  // Preflop, measured only where the parameter's meaning applies.
  unopenedOpportunities: Record<PosGroup, number>
  unopenedEntered: Record<PosGroup, number>
  unopenedRaised: Record<PosGroup, number>
  vpipHands: number
  pfrHands: number
  limpHands: number
  threeBetOpportunities: number
  threeBets: number
  facedThreeBet: number
  foldedToThreeBet: number
  // Postflop
  cbetOpportunities: number
  cbets: number
  facedFlopBet: number
  foldedToFlopBet: number
  postflopBets: number
  postflopCalls: number
  showdowns: number
  netBb: number
}

const zeroPos = (): Record<PosGroup, number> => ({ EP: 0, MP: 0, LP: 0, SB: 0, BB: 0 })
const zero = (): Counters => ({
  handsDealt: 0,
  unopenedOpportunities: zeroPos(),
  unopenedEntered: zeroPos(),
  unopenedRaised: zeroPos(),
  vpipHands: 0,
  pfrHands: 0,
  limpHands: 0,
  threeBetOpportunities: 0,
  threeBets: 0,
  facedThreeBet: 0,
  foldedToThreeBet: 0,
  cbetOpportunities: 0,
  cbets: 0,
  facedFlopBet: 0,
  foldedToFlopBet: 0,
  postflopBets: 0,
  postflopCalls: 0,
  showdowns: 0,
  netBb: 0,
})

const profiles: Profile[] = LINEUP.map((a, i) =>
  makeProfile(a, 4242 + i * 7919, { name: `${a}${i}`, id: `s${i}` }),
)
const counters: Counters[] = profiles.map(() => zero())
const rng = makeRng(20260918)

let stacks = profiles.map((p) => Math.round(p.buyInBb * CONFIG.bb))
const t0 = performance.now()

for (let hand = 0; hand < HANDS; hand++) {
  // Keep everyone playable: live players rebuy, and a table of one big stack and
  // eight busted seats would stop measuring anything.
  for (let i = 0; i < stacks.length; i++) {
    const p = profiles[i]!
    const minBb = p.topUpBelowBb ?? 25
    if (stacks[i]! < minBb * CONFIG.bb) stacks[i] = Math.round(p.buyInBb * CONFIG.bb)
  }

  const seats: SeatSetup[] = profiles.map((p, i) => ({ playerId: p.id, stack: stacks[i]! }))
  const startStacks = [...stacks]
  let { state } = createHand({
    handId: `h${hand}`,
    seed: hand * 104729 + 7,
    config: CONFIG,
    seats,
    buttonSeat: hand % 9,
    revealAll: true,
  })

  for (const s of state.seats) if (s.status !== 'out') counters[s.seatIndex]!.handsDealt++

  const enteredPreflop = new Set<number>()
  const raisedPreflop = new Set<number>()
  const limpedPreflop = new Set<number>()

  let guard = 0
  while (state.street !== 'complete') {
    if (guard++ > 300) throw new Error(`hand ${hand} did not terminate`)
    const seatIndex = state.actingSeat!
    const profile = profiles[seatIndex]!
    const c = counters[seatIndex]!
    const { action, dist, node } = decideForSeat(state, seatIndex, profile, 'steady', rng)

    if (node.street === 'preflop') {
      if (node.raisesBefore === 0 && node.limpers === 0) {
        c.unopenedOpportunities[node.posGroup]++
        if (action.type === 'call' || action.type === 'raise' || action.type === 'bet') {
          c.unopenedEntered[node.posGroup]++
        }
        if (action.type === 'raise' || action.type === 'bet') c.unopenedRaised[node.posGroup]++
      }
      if (node.raisesBefore === 1) {
        c.threeBetOpportunities++
        if (action.type === 'raise') c.threeBets++
      }
      if (node.raisesBefore >= 2 && raisedPreflop.has(seatIndex)) {
        c.facedThreeBet++
        if (action.type === 'fold') c.foldedToThreeBet++
      }
      if (action.type === 'call' || action.type === 'raise' || action.type === 'bet') {
        enteredPreflop.add(seatIndex)
      }
      if (action.type === 'raise' || action.type === 'bet') raisedPreflop.add(seatIndex)
      else if (action.type === 'call' && node.raisesBefore === 0) limpedPreflop.add(seatIndex)
    } else {
      if (node.street === 'flop' && node.wasAggressor && node.facingBet === 0) {
        c.cbetOpportunities++
        if (action.type === 'bet' || action.type === 'raise') c.cbets++
      }
      if (node.street === 'flop' && node.facingBet > 0) {
        c.facedFlopBet++
        if (action.type === 'fold') c.foldedToFlopBet++
      }
      if (action.type === 'bet' || action.type === 'raise') c.postflopBets++
      if (action.type === 'call') c.postflopCalls++
    }

    state = applyAction(state, action).state
  }

  for (const seat of enteredPreflop) counters[seat]!.vpipHands++
  for (const seat of raisedPreflop) counters[seat]!.pfrHands++
  for (const seat of limpedPreflop) counters[seat]!.limpHands++

  // A showdown happened if more than one contender remained at the end.
  const contenders = state.seats.filter((s) => s.status === 'active' || s.status === 'allin')
  if (contenders.length > 1) {
    for (const s of contenders) if (enteredPreflop.has(s.seatIndex)) counters[s.seatIndex]!.showdowns++
  }

  stacks = state.seats.map((s) => s.stack)
  for (let i = 0; i < stacks.length; i++) {
    counters[i]!.netBb += (stacks[i]! - startStacks[i]!) / CONFIG.bb
  }
}

const elapsed = (performance.now() - t0) / 1000

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const pct = (n: number, d: number): string => (d === 0 ? '   -  ' : `${((n / d) * 100).toFixed(1)}%`.padStart(6))
const num = (x: number, w = 6, dp = 2): string => x.toFixed(dp).padStart(w)

console.log(`\n${HANDS.toLocaleString()} hands, 9-handed $${CONFIG.sb}/$${CONFIG.bb}, gear shifts off, ${elapsed.toFixed(1)}s (${(HANDS / elapsed).toFixed(0)} hands/sec)\n`)

interface Failure {
  seat: number
  what: string
  measured: number
  target: number
  tolerance: number
}
const failures: Failure[] = []

function check(seat: number, what: string, measured: number, target: number, tolerance: number) {
  if (Math.abs(measured - target) > tolerance) {
    failures.push({ seat, what, measured, target, tolerance })
  }
}

console.log('PREFLOP: entry frequency in a pot with no raises and no limpers')
console.log('  measured/target, target = the effective width after positional flattening')
console.log('seat type    ' + (['EP', 'MP', 'LP', 'SB', 'BB'] as PosGroup[]).map((g) => g.padStart(14)).join(''))
for (let i = 0; i < profiles.length; i++) {
  const p = profiles[i]!
  const c = counters[i]!
  const cells: string[] = []
  for (const g of ['EP', 'MP', 'LP', 'SB', 'BB'] as PosGroup[]) {
    const opp = c.unopenedOpportunities[g]
    const entered = opp === 0 ? 0 : c.unopenedEntered[g] / opp
    const target = effectiveVpip(p, g)
    cells.push(`${(entered * 100).toFixed(0)}/${(target * 100).toFixed(0)}`.padStart(14))
    if (opp > 250) check(i, `vpip ${g}`, entered, target, 0.05)
  }
  console.log(`${String(i).padEnd(5)}${p.archetype.padEnd(8)}${cells.join('')}`)
}

console.log('\nPREFLOP: raise-first frequency in an unopened pot (measured/target)')
console.log('seat type    ' + (['EP', 'MP', 'LP', 'SB', 'BB'] as PosGroup[]).map((g) => g.padStart(14)).join(''))
for (let i = 0; i < profiles.length; i++) {
  const p = profiles[i]!
  const c = counters[i]!
  const cells: string[] = []
  for (const g of ['EP', 'MP', 'LP', 'SB', 'BB'] as PosGroup[]) {
    const opp = c.unopenedOpportunities[g]
    const raised = opp === 0 ? 0 : c.unopenedRaised[g] / opp
    // With limpers ahead the raising range widens by design, so the target is a
    // band rather than a point: compare against the unopened-pot parameter with
    // a wider tolerance.
    const target = effectivePfr(p, g)
    cells.push(`${(raised * 100).toFixed(0)}/${(target * 100).toFixed(0)}`.padStart(14))
    if (opp > 250) check(i, `pfr ${g}`, raised, target, 0.06)
  }
  console.log(`${String(i).padEnd(5)}${p.archetype.padEnd(8)}${cells.join('')}`)
}

console.log('\nTABLE READ: what a player watching this table would write down')
console.log('seat type     VPIP   PFR  limp%  3bet  fold3B  cbetF  foldF  AF    WTSD   bb/100')
for (let i = 0; i < profiles.length; i++) {
  const p = profiles[i]!
  const c = counters[i]!
  const af = c.postflopCalls === 0 ? Infinity : c.postflopBets / c.postflopCalls
  console.log(
    `${String(i).padEnd(5)}${p.archetype.padEnd(7)}` +
      pct(c.vpipHands, c.handsDealt) +
      pct(c.pfrHands, c.handsDealt) +
      pct(c.limpHands, c.handsDealt) +
      pct(c.threeBets, c.threeBetOpportunities) +
      pct(c.foldedToThreeBet, c.facedThreeBet) +
      pct(c.cbets, c.cbetOpportunities) +
      pct(c.foldedToFlopBet, c.facedFlopBet) +
      num(af, 6, 2) +
      pct(c.showdowns, c.vpipHands) +
      num((c.netBb / c.handsDealt) * 100, 9, 1),
  )
}

// ---------------------------------------------------------------------------
// Archetype-level assertions from the playbook
// ---------------------------------------------------------------------------

console.log('\nPLAYBOOK CHECKS')
const byArchetype = new Map<Archetype, { vpip: number; unopenedVpip: number; pfr: number; af: number; foldFlop: number; limp: number; n: number }>()
for (let i = 0; i < profiles.length; i++) {
  const a = profiles[i]!.archetype
  const c = counters[i]!
  const e = byArchetype.get(a) ?? { vpip: 0, unopenedVpip: 0, pfr: 0, af: 0, foldFlop: 0, limp: 0, n: 0 }
  e.vpip += c.vpipHands / c.handsDealt
  {
    let opp = 0
    let ent = 0
    for (const g of ['EP', 'MP', 'LP', 'SB', 'BB'] as PosGroup[]) {
      opp += c.unopenedOpportunities[g]
      ent += c.unopenedEntered[g]
    }
    e.unopenedVpip += opp === 0 ? 0 : ent / opp
  }
  e.pfr += c.pfrHands / c.handsDealt
  e.af += c.postflopCalls === 0 ? 5 : c.postflopBets / c.postflopCalls
  e.foldFlop += c.facedFlopBet === 0 ? 0 : c.foldedToFlopBet / c.facedFlopBet
  e.limp += c.limpHands / c.handsDealt
  e.n++
  byArchetype.set(a, e)
}

type Measured = { vpip: number; unopenedVpip: number; pfr: number; af: number; foldFlop: number; limp: number }

const expectations: {
  archetype: Archetype
  label: string
  test: (m: Measured) => boolean
  describe: (m: Measured) => string
}[] = [
  {
    archetype: 'LP',
    label: 'station is loose (VPIP over 40%) and limps more than it raises',
    test: (m) => m.vpip > 0.4 && m.limp > m.pfr * 2,
    describe: (m) => `VPIP ${(m.vpip * 100).toFixed(1)}%, limp ${(m.limp * 100).toFixed(1)}%, PFR ${(m.pfr * 100).toFixed(1)}%`,
  },
  {
    archetype: 'LP',
    label: 'station is passive (aggression factor under 1)',
    test: (m) => m.af < 1,
    describe: (m) => `AF ${m.af.toFixed(2)}`,
  },
  {
    archetype: 'MANIAC',
    label: 'maniac is loose and aggressive (VPIP over 50%, AF over 1.5)',
    test: (m) => m.vpip > 0.5 && m.af > 1.5,
    describe: (m) => `VPIP ${(m.vpip * 100).toFixed(1)}%, AF ${m.af.toFixed(2)}`,
  },
  {
    archetype: 'MANIAC',
    label: 'maniac barely folds to a flop bet (under 35%)',
    test: (m) => m.foldFlop < 0.35,
    describe: (m) => `fold to flop bet ${(m.foldFlop * 100).toFixed(1)}%`,
  },
  {
    archetype: 'LAG',
    label: 'competent LAG opens wide when given the chance (over 30% unopened)',
    test: (m) => m.unopenedVpip > 0.3,
    describe: (m) => `unopened entry ${(m.unopenedVpip * 100).toFixed(1)}%, headline VPIP ${(m.vpip * 100).toFixed(1)}%`,
  },
  {
    archetype: 'LAG',
    label: 'competent LAG folds flops far more than a maniac does',
    test: (m) => m.foldFlop > 0.3,
    describe: (m) => `fold to flop bet ${(m.foldFlop * 100).toFixed(1)}%`,
  },
  {
    archetype: 'TP',
    label: 'rock is tight (VPIP under 22%) and passive (AF under 1)',
    test: (m) => m.vpip < 0.22 && m.af < 1,
    describe: (m) => `VPIP ${(m.vpip * 100).toFixed(1)}%, AF ${m.af.toFixed(2)}`,
  },
  {
    archetype: 'TAG',
    label: 'reg is tight (VPIP under 32%) and aggressive (AF over 1.2)',
    test: (m) => m.vpip < 0.32 && m.af > 1.2,
    describe: (m) => `VPIP ${(m.vpip * 100).toFixed(1)}%, AF ${m.af.toFixed(2)}`,
  },
  {
    archetype: 'TAG',
    label: 'reg raises most of the hands it plays (PFR over 70% of VPIP)',
    test: (m) => m.pfr > m.vpip * 0.7,
    describe: (m) => `PFR ${(m.pfr * 100).toFixed(1)}% of VPIP ${(m.vpip * 100).toFixed(1)}%`,
  },
]

let playbookFailures = 0
for (const e of expectations) {
  const raw = byArchetype.get(e.archetype)
  if (!raw) continue
  const m: Measured = {
    vpip: raw.vpip / raw.n,
    unopenedVpip: raw.unopenedVpip / raw.n,
    pfr: raw.pfr / raw.n,
    af: raw.af / raw.n,
    foldFlop: raw.foldFlop / raw.n,
    limp: raw.limp / raw.n,
  }
  const ok = e.test(m)
  if (!ok) playbookFailures++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${ARCHETYPE_LABELS[e.archetype]}: ${e.label}`)
  console.log(`        ${e.describe(m)}`)
}

// Identifiability: the types must be distinguishable on the two axes the app
// trains, or the tagging drill has no signal.
const lp = byArchetype.get('LP')!
const man = byArchetype.get('MANIAC')!
const lag = byArchetype.get('LAG')!
const tp = byArchetype.get('TP')!
const tag = byArchetype.get('TAG')!
const avgV = (e: typeof lp) => e.vpip / e.n
const avgA = (e: typeof lp) => e.af / e.n
console.log('\n  separation on the two axes (looseness and aggression):')
for (const [name, e] of [['LP', lp], ['MANIAC', man], ['LAG', lag], ['TP', tp], ['TAG', tag]] as const) {
  console.log(
    `    ${name.padEnd(7)} VPIP ${(avgV(e) * 100).toFixed(1)}%  unopened ${((e.unopenedVpip / e.n) * 100).toFixed(1)}%  AF ${avgA(e).toFixed(2)}`,
  )
}

if (failures.length > 0) {
  console.log(`\nFREQUENCY MISSES (${failures.length}):`)
  for (const f of failures.slice(0, 30)) {
    console.log(
      `  seat ${f.seat} (${profiles[f.seat]!.archetype}) ${f.what}: measured ${(f.measured * 100).toFixed(1)}%, target ${(f.target * 100).toFixed(1)}%`,
    )
  }
}

const total = failures.length + playbookFailures
console.log(total === 0 ? '\nALL CHECKS PASS\n' : `\n${total} CHECKS FAILED\n`)
process.exit(total === 0 ? 0 : 1)
