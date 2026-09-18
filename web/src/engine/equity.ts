/**
 * Equity: hero's expected share of the pot against one or more weighted ranges.
 *
 * Postflop is exact enumeration, which is affordable because the evaluator runs
 * at ~16M hands/sec:
 *   river  1 runout   x ~990 combos  = negligible
 *   turn   46 runouts x ~1035 combos = ~48k evaluations
 *   flop   1081 runouts x ~1081 combos = ~1.1M evaluations, under 100 ms
 *
 * Preflop has C(48,5) = 1.7M runouts per villain combo, so it is Monte Carlo.
 *
 * Multiway is Monte Carlo at every street, with rejection sampling from each
 * villain's weighted range. This is the same estimator as the Python
 * scripts/session_review_fast.py, so the two agree by construction.
 */

import { NUM_CARDS, type Card } from './cards'
import { evaluate, evaluate7 } from './evaluator'
import { NUM_COMBOS, COMBO_HI, COMBO_LO, type ComboIndex } from './hand-classes'
import { makeRng, type Rng } from './rng'
import type { ComboWeights } from './range'

export interface EquityResult {
  /** Expected share of the pot: wins count 1, an n-way chop counts 1/n. */
  equity: number
  /** Fraction of runouts hero wins outright. */
  win: number
  /** Fraction where hero is in a chop. */
  tie: number
  /** True when computed by full enumeration rather than sampling. */
  exact: boolean
  /** Enumerated (runout, combo) pairs, or Monte Carlo samples. */
  samples: number
  /** Standard error of `equity`; 0 when exact. */
  stderr: number
}

export interface EquityOptions {
  /** Monte Carlo sample count. Ignored when the computation is exact. */
  trials?: number
  /** Seed for reproducibility. */
  seed?: number
  /**
   * Prefer speed over exactness on the flop, where enumeration costs ~1.1M
   * evaluations. Use for per-keystroke UI feedback; omit for scoring.
   */
  fast?: boolean
}

const EMPTY: EquityResult = { equity: 0, win: 0, tie: 0, exact: true, samples: 0, stderr: 0 }

/** Combos of a weighted range that are live given the dead cards. */
function liveCombos(
  weights: ComboWeights,
  dead: Uint8Array,
): { combos: Uint16Array; ws: Float64Array; total: number } {
  const idx: number[] = []
  const w: number[] = []
  let total = 0
  for (let ci = 0; ci < NUM_COMBOS; ci++) {
    const wt = weights[ci]!
    if (wt <= 0) continue
    if (dead[COMBO_HI[ci]!] || dead[COMBO_LO[ci]!]) continue
    idx.push(ci)
    w.push(wt)
    total += wt
  }
  return { combos: Uint16Array.from(idx), ws: Float64Array.from(w), total }
}

/**
 * Hero equity against a single weighted range. Exact postflop, Monte Carlo
 * preflop.
 */
export function equityVsRange(
  hero: readonly [Card, Card],
  villain: ComboWeights,
  board: readonly Card[],
  opts: EquityOptions = {},
): EquityResult {
  const dead = new Uint8Array(NUM_CARDS)
  dead[hero[0]] = 1
  dead[hero[1]] = 1
  for (const c of board) dead[c] = 1

  const live = liveCombos(villain, dead)
  if (live.total <= 0) return EMPTY

  if (board.length === 0) return preflopMc(hero, live, dead, opts)
  if (board.length === 3 && opts.fast) return mcVsRanges(hero, [live], dead, board, opts, 20_000)
  if (board.length === 3) return exactFlop(hero, live, dead, board)
  if (board.length === 4) return exactTurn(hero, live, dead, board)
  if (board.length === 5) return exactRiver(hero, live, board)
  throw new Error(`board must be 0, 3, 4 or 5 cards; got ${board.length}`)
}

function exactRiver(
  hero: readonly [Card, Card],
  live: { combos: Uint16Array; ws: Float64Array; total: number },
  board: readonly Card[],
): EquityResult {
  const heroScore = evaluate7(hero[0], hero[1], board[0]!, board[1]!, board[2]!, board[3]!, board[4]!)
  let acc = 0
  let wsum = 0
  let win = 0
  let tie = 0
  for (let k = 0; k < live.combos.length; k++) {
    const ci = live.combos[k]!
    const w = live.ws[k]!
    const vs = evaluate7(COMBO_HI[ci]!, COMBO_LO[ci]!, board[0]!, board[1]!, board[2]!, board[3]!, board[4]!)
    wsum += w
    if (heroScore > vs) {
      acc += w
      win += w
    } else if (heroScore === vs) {
      acc += w / 2
      tie += w
    }
  }
  return {
    equity: acc / wsum,
    win: win / wsum,
    tie: tie / wsum,
    exact: true,
    samples: live.combos.length,
    stderr: 0,
  }
}

function exactTurn(
  hero: readonly [Card, Card],
  live: { combos: Uint16Array; ws: Float64Array; total: number },
  dead: Uint8Array,
  board: readonly Card[],
): EquityResult {
  let acc = 0
  let wsum = 0
  let win = 0
  let tie = 0
  let samples = 0
  const b0 = board[0]!, b1 = board[1]!, b2 = board[2]!, b3 = board[3]!
  for (let river = 0; river < NUM_CARDS; river++) {
    if (dead[river]) continue
    const heroScore = evaluate7(hero[0], hero[1], b0, b1, b2, b3, river)
    for (let k = 0; k < live.combos.length; k++) {
      const ci = live.combos[k]!
      const hi = COMBO_HI[ci]!
      const lo = COMBO_LO[ci]!
      if (hi === river || lo === river) continue
      const w = live.ws[k]!
      const vs = evaluate7(hi, lo, b0, b1, b2, b3, river)
      wsum += w
      samples++
      if (heroScore > vs) {
        acc += w
        win += w
      } else if (heroScore === vs) {
        acc += w / 2
        tie += w
      }
    }
  }
  return { equity: acc / wsum, win: win / wsum, tie: tie / wsum, exact: true, samples, stderr: 0 }
}

function exactFlop(
  hero: readonly [Card, Card],
  live: { combos: Uint16Array; ws: Float64Array; total: number },
  dead: Uint8Array,
  board: readonly Card[],
): EquityResult {
  let acc = 0
  let wsum = 0
  let win = 0
  let tie = 0
  let samples = 0
  const b0 = board[0]!, b1 = board[1]!, b2 = board[2]!
  const remaining: number[] = []
  for (let c = 0; c < NUM_CARDS; c++) if (!dead[c]) remaining.push(c)

  for (let i = 0; i < remaining.length; i++) {
    const t = remaining[i]!
    for (let j = i + 1; j < remaining.length; j++) {
      const r = remaining[j]!
      const heroScore = evaluate7(hero[0], hero[1], b0, b1, b2, t, r)
      for (let k = 0; k < live.combos.length; k++) {
        const ci = live.combos[k]!
        const hi = COMBO_HI[ci]!
        const lo = COMBO_LO[ci]!
        if (hi === t || hi === r || lo === t || lo === r) continue
        const w = live.ws[k]!
        const vs = evaluate7(hi, lo, b0, b1, b2, t, r)
        wsum += w
        samples++
        if (heroScore > vs) {
          acc += w
          win += w
        } else if (heroScore === vs) {
          acc += w / 2
          tie += w
        }
      }
    }
  }
  return { equity: acc / wsum, win: win / wsum, tie: tie / wsum, exact: true, samples, stderr: 0 }
}

/** Cumulative weights for O(log n) weighted sampling. */
function cumulative(ws: Float64Array): Float64Array {
  const c = new Float64Array(ws.length)
  let acc = 0
  for (let i = 0; i < ws.length; i++) {
    acc += ws[i]!
    c[i] = acc
  }
  return c
}

function sampleFromCum(cum: Float64Array, rng: Rng): number {
  const target = rng.next() * cum[cum.length - 1]!
  let lo = 0
  let hi = cum.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cum[mid]! < target) lo = mid + 1
    else hi = mid
  }
  return lo
}

function preflopMc(
  hero: readonly [Card, Card],
  live: { combos: Uint16Array; ws: Float64Array; total: number },
  dead: Uint8Array,
  opts: EquityOptions,
): EquityResult {
  return mcVsRanges(hero, [live], dead, [], opts, 20_000)
}

type Live = { combos: Uint16Array; ws: Float64Array; total: number }

function mcVsRanges(
  hero: readonly [Card, Card],
  lives: Live[],
  dead: Uint8Array,
  board: readonly Card[],
  opts: EquityOptions,
  defaultTrials: number,
): EquityResult {
  const trials = opts.trials ?? defaultTrials
  const rng = makeRng(opts.seed ?? 0x5eed)
  const cums = lives.map((l) => cumulative(l.ws))
  const used = new Uint8Array(NUM_CARDS)
  const need = 5 - board.length
  const full = new Array<Card>(7)
  full[0] = hero[0]
  full[1] = hero[1]
  for (let i = 0; i < board.length; i++) full[2 + i] = board[i]!
  const oppCards = new Array<Card>(lives.length * 2)

  let acc = 0
  let accSq = 0
  let win = 0
  let tie = 0
  let done = 0

  for (let t = 0; t < trials; t++) {
    used.set(dead)
    let ok = true
    for (let v = 0; v < lives.length; v++) {
      let placed = false
      for (let attempt = 0; attempt < 200; attempt++) {
        const k = sampleFromCum(cums[v]!, rng)
        const ci = lives[v]!.combos[k]!
        const hi = COMBO_HI[ci]!
        const lo = COMBO_LO[ci]!
        if (used[hi] || used[lo]) continue
        used[hi] = 1
        used[lo] = 1
        oppCards[v * 2] = hi
        oppCards[v * 2 + 1] = lo
        placed = true
        break
      }
      if (!placed) {
        ok = false
        break
      }
    }
    if (!ok) continue

    for (let i = 0; i < need; i++) {
      let c: number
      do {
        c = rng.int(NUM_CARDS)
      } while (used[c])
      used[c] = 1
      full[2 + board.length + i] = c
    }

    const heroScore = evaluate7(full[0]!, full[1]!, full[2]!, full[3]!, full[4]!, full[5]!, full[6]!)
    let best = heroScore
    let ties = 1
    let heroBest = true
    for (let v = 0; v < lives.length; v++) {
      const vs = evaluate7(
        oppCards[v * 2]!,
        oppCards[v * 2 + 1]!,
        full[2]!,
        full[3]!,
        full[4]!,
        full[5]!,
        full[6]!,
      )
      if (vs > best) {
        heroBest = false
        break
      }
      if (vs === best) ties++
    }
    let share = 0
    if (heroBest) {
      share = 1 / ties
      if (ties === 1) win++
      else tie++
    }
    acc += share
    accSq += share * share
    done++

    // Free the runout cards for the next trial (used is reset from dead anyway).
  }

  if (done === 0) return EMPTY
  const equity = acc / done
  const variance = Math.max(0, accSq / done - equity * equity)
  return {
    equity,
    win: win / done,
    tie: tie / done,
    exact: false,
    samples: done,
    stderr: Math.sqrt(variance / done),
  }
}

/**
 * Hero equity against several villains at once, each with their own weighted
 * range. Always Monte Carlo: the joint enumeration is combinatorially large and
 * multiway spots are approximate by nature (real villains do not all get to
 * showdown).
 */
export function equityMultiway(
  hero: readonly [Card, Card],
  villains: readonly ComboWeights[],
  board: readonly Card[],
  opts: EquityOptions = {},
): EquityResult {
  if (villains.length === 0) return { ...EMPTY, equity: 1, win: 1 }
  if (villains.length === 1) return equityVsRange(hero, villains[0]!, board, opts)

  const dead = new Uint8Array(NUM_CARDS)
  dead[hero[0]] = 1
  dead[hero[1]] = 1
  for (const c of board) dead[c] = 1

  const lives: Live[] = []
  for (const v of villains) {
    const l = liveCombos(v, dead)
    if (l.total <= 0) return EMPTY
    lives.push(l)
  }
  return mcVsRanges(hero, lives, dead, board, opts, 40_000)
}

/**
 * Range versus range: the average equity of every hero combo, weighted. Used by
 * the review screen to answer "what would my read have cost me".
 */
export function equityRangeVsRange(
  heroRange: ComboWeights,
  villainRange: ComboWeights,
  board: readonly Card[],
  opts: EquityOptions = {},
): EquityResult {
  const dead = new Uint8Array(NUM_CARDS)
  for (const c of board) dead[c] = 1
  const heroLive = liveCombos(heroRange, dead)
  if (heroLive.total <= 0) return EMPTY

  const trials = opts.trials ?? 60_000
  const rng = makeRng(opts.seed ?? 0xbeef)
  const heroCum = cumulative(heroLive.ws)
  let acc = 0
  let accSq = 0
  let done = 0
  // Sample many hero combos rather than a few deeply: the variance here is
  // dominated by which hand hero holds, not by the runout.
  const outerN = Math.min(240, Math.max(40, heroLive.combos.length))
  const perHeroTrials = Math.max(150, Math.floor(trials / outerN))

  for (let outer = 0; outer < outerN; outer++) {
    const k = sampleFromCum(heroCum, rng)
    const ci = heroLive.combos[k]!
    const hero: [Card, Card] = [COMBO_HI[ci]!, COMBO_LO[ci]!]
    const r = equityVsRange(hero, villainRange, board, {
      trials: perHeroTrials,
      seed: (opts.seed ?? 0xbeef) + outer,
      fast: true,
    })
    if (r.samples === 0) continue
    acc += r.equity
    accSq += r.equity * r.equity
    done++
  }
  if (done === 0) return EMPTY
  const equity = acc / done
  const variance = Math.max(0, accSq / done - equity * equity)
  return { equity, win: 0, tie: 0, exact: false, samples: done * perHeroTrials, stderr: Math.sqrt(variance / done) }
}
