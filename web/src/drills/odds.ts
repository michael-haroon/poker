/**
 * The price drill: betting against draws, and calling with them.
 *
 * The exercise is the decision, not the arithmetic. Every spot is a made hand
 * against a draw with both hands known, so the drawer's chance is computed exactly
 * by enumerating the deck rather than by the rule of 2 and 4. The user's answer is
 * then judged on one question: at this price, is calling a mistake?
 *
 *   betting side   hero has the made hand and picks a size. Enough means the
 *                  draw's call loses money on direct odds.
 *   calling side   hero has the draw (or a hand preflop) and faces a bet. Right
 *                  means calling when calling makes money, folding when not.
 *
 * Pricing convention, which is the one a real hand follows:
 *   - On the turn there is one card to come.
 *   - On the flop with stacks behind, a bet buys one card, because there is
 *     another bet coming on the turn.
 *   - On the flop when the bet is all in, the caller sees both cards.
 *
 * Direct odds only. Implied odds are reported alongside, as the amount the
 * caller would have to win later to make a losing call break even, rather than
 * folded into the verdict, because how much more you get paid is a read on the
 * opponent and this drill is about the price.
 */

import { makeCard, rankOf, suitOf, NUM_CARDS, type Card } from '../engine/cards'
import { describeScore, evaluate, evaluate7 } from '../engine/evaluator'
import { makeRng, type Rng } from '../engine/rng'
import { requiredEquity, roundToChips } from '../engine/money'
import { topPercent } from '../engine/ranking'
import { blockersFrom, expandToCombos, type RangeWeights } from '../engine/range'
import { equityVsRange } from '../engine/equity'
import { CLASS_INFO, classOfCombo, comboIndex } from '../engine/hand-classes'

export type DrawKind = 'flush' | 'oesd' | 'gutshot' | 'combo' | 'boat'
export type Side = 'bet' | 'call'
export type DrillStreet = 'preflop' | 'flop' | 'turn'

export const DRAW_KINDS: readonly DrawKind[] = ['flush', 'oesd', 'gutshot', 'combo', 'boat']

export const DRAW_LABELS: Readonly<Record<DrawKind, string>> = {
  flush: 'Flush draw',
  oesd: 'Open-ended straight',
  gutshot: 'Gutshot',
  combo: 'Flush + straight',
  boat: 'Full house draw',
}

/**
 * How far from the exact break-even an answer counts as borderline. A point and a
 * half of equity is a few dollars in a normal pot, and smaller than the
 * difference between this opponent's exact hand and anything you could put them
 * on at a table.
 */
export const CLOSE = 0.015

// ---------------------------------------------------------------------------
// Draw arithmetic
// ---------------------------------------------------------------------------

export interface DrawMath {
  /** Next cards that put the drawer ahead. */
  outs: Card[]
  /** Next cards that leave them tied. */
  splits: Card[]
  /** Cards that could come next. */
  unseen: number
  /** Drawer's equity over the next card only. */
  eqOne: number
  /** Drawer's equity through the river. Equals eqOne on the turn. */
  eqTwo: number
}

/** Exact drawer equity against a known made hand, by enumerating the deck. */
export function drawMath(drawer: readonly Card[], made: readonly Card[], board: readonly Card[]): DrawMath {
  if (board.length !== 3 && board.length !== 4) throw new Error('drawMath needs a flop or a turn')
  const dead = new Uint8Array(NUM_CARDS)
  for (const c of [...drawer, ...made, ...board]) dead[c] = 1
  const live: Card[] = []
  for (let c = 0; c < NUM_CARDS; c++) if (!dead[c]) live.push(c)

  const outs: Card[] = []
  const splits: Card[] = []
  for (const c of live) {
    const d = evaluate([...drawer, ...board, c])
    const m = evaluate([...made, ...board, c])
    if (d > m) outs.push(c)
    else if (d === m) splits.push(c)
  }
  const eqOne = (outs.length + splits.length / 2) / live.length

  let eqTwo = eqOne
  if (board.length === 3) {
    const [b0, b1, b2] = board as [Card, Card, Card]
    const [d0, d1] = drawer as [Card, Card]
    const [m0, m1] = made as [Card, Card]
    let acc = 0
    let n = 0
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const t = live[i]!
        const r = live[j]!
        const d = evaluate7(d0, d1, b0, b1, b2, t, r)
        const m = evaluate7(m0, m1, b0, b1, b2, t, r)
        acc += d > m ? 1 : d === m ? 0.5 : 0
        n++
      }
    }
    eqTwo = acc / n
  }
  return { outs, splits, unseen: live.length, eqOne, eqTwo }
}

// ---------------------------------------------------------------------------
// Spots
// ---------------------------------------------------------------------------

export interface PostflopSpot {
  type: 'postflop'
  seed: number
  side: Side
  street: 'flop' | 'turn'
  draw: DrawKind
  /** What the drawing hand holds, e.g. "Nut flush draw". */
  drawLabel: string
  /** What the made hand holds now, e.g. "Pair of kings". */
  madeLabel: string
  hero: [Card, Card]
  villain: [Card, Card]
  /** In the order dealt; the fourth card is the turn. */
  board: Card[]
  /** One sentence about the turn card, when it changed the hand. */
  turnNote: string | null
  /** In the middle before the bet this spot is about. */
  pot: number
  /** Effective stack behind, before the bet. */
  stack: number
  /** Calling side only: the bet hero faces. */
  facing: number
  math: DrawMath
}

export interface PreflopSpot {
  type: 'preflop'
  seed: number
  side: 'call'
  street: 'preflop'
  draw: null
  hero: [Card, Card]
  heroClass: string
  villainRange: RangeWeights
  rangePercent: number
  /** "You are in the big blind. The button moves all in for 25bb." */
  story: string
  /** Everything in the middle, including the shove. */
  pot: number
  toCall: number
  bb: number
  /** Monte Carlo, 40,000 runouts: standard error about a quarter of a point. */
  equity: number
}

export type Spot = PostflopSpot | PreflopSpot

/** Which hand the drawer holds. */
export const drawerCards = (s: PostflopSpot): [Card, Card] => (s.side === 'bet' ? s.villain : s.hero)
export const madeCards = (s: PostflopSpot): [Card, Card] => (s.side === 'bet' ? s.hero : s.villain)

// ---------------------------------------------------------------------------
// Judging
// ---------------------------------------------------------------------------

export interface Pricing {
  /** Drawer's equity at this price: one card or two, depending on the bet. */
  equity: number
  cards: 1 | 2
  allIn: boolean
}

/** The equity a bet of this size lets the drawer realise, per the convention above. */
export function pricingFor(s: PostflopSpot, bet: number): Pricing {
  const allIn = bet >= s.stack
  if (s.street === 'flop' && allIn) return { equity: s.math.eqTwo, cards: 2, allIn }
  return { equity: s.math.eqOne, cards: 1, allIn }
}

/** Direct-odds EV of calling `toCall` into `potWithBet` with `equity`. */
export function callEv(equity: number, potWithBet: number, toCall: number): number {
  return equity * potWithBet - (1 - equity) * toCall
}

/**
 * The largest bet into `pot` a hand with this equity can call on direct odds.
 * Solves e = b / (pot + 2b). No limit once equity reaches a half.
 */
export function maxCallableBet(equity: number, pot: number): number {
  if (equity >= 0.5) return Infinity
  return (equity * pot) / (1 - 2 * equity)
}

/**
 * What a hand with this much equity would need to win on later streets, when it
 * gets there, for a direct-odds losing call to break even. Zero when the call
 * already makes money.
 */
export function impliedOddsNeeded(equity: number, potWithBet: number, toCall: number): number {
  const ev = callEv(equity, potWithBet, toCall)
  if (ev >= 0 || equity <= 0) return ev >= 0 ? 0 : Infinity
  return -ev / equity
}

export type CallAnswer = 'call' | 'fold'

export interface CallVerdict {
  best: CallAnswer | 'either'
  equity: number
  required: number
  /** EV of calling over folding, direct odds. */
  ev: number
  cards: 1 | 2
  allIn: boolean
  toCall: number
  potWithBet: number
  impliedNeeded: number
  /** Postflop: the biggest bet they could have made that you could still call. */
  maxCallable: number
}

function verdictFromPrice(equity: number, potWithBet: number, toCall: number, cards: 1 | 2, allIn: boolean, potBefore: number): CallVerdict {
  const required = requiredEquity(potWithBet, toCall)
  const best: CallVerdict['best'] =
    Math.abs(equity - required) < CLOSE ? 'either' : equity > required ? 'call' : 'fold'
  return {
    best,
    equity,
    required,
    ev: callEv(equity, potWithBet, toCall),
    cards,
    allIn,
    toCall,
    potWithBet,
    impliedNeeded: impliedOddsNeeded(equity, potWithBet, toCall),
    maxCallable: maxCallableBet(equity, potBefore),
  }
}

export function judgeCall(s: Spot): CallVerdict {
  if (s.type === 'preflop') return verdictFromPrice(s.equity, s.pot, s.toCall, 2, true, s.pot - s.toCall)
  const p = pricingFor(s, s.facing)
  return verdictFromPrice(p.equity, s.pot + s.facing, s.facing, p.cards, p.allIn, s.pot)
}

export type BetResult = 'enough' | 'close' | 'short' | 'cannot'

export interface BetVerdict {
  result: BetResult
  bet: number
  equity: number
  /** What the drawer needs to call this bet. Zero on a check. */
  required: number
  /** The drawer's direct-odds EV of calling. Positive means you under-charged. */
  callerEv: number
  cards: 1 | 2
  allIn: boolean
  /** Smallest bet that makes calling a mistake, or null if none does. */
  minBet: number | null
}

/**
 * The smallest whole-dollar bet that makes the draw's call lose money. On the
 * flop, a bet that is all in prices two cards instead of one, so being able to
 * price out one card does not mean you can price out two.
 */
export function minBetToDeny(s: PostflopSpot): number | null {
  const e1 = s.math.eqOne
  if (e1 < 0.5) {
    const b = Math.floor(maxCallableBet(e1, s.pot)) + 1
    if (b < s.stack) return b
  }
  const all = pricingFor(s, s.stack)
  return requiredEquity(s.pot + s.stack, s.stack) > all.equity ? s.stack : null
}

export function judgeBet(s: PostflopSpot, bet: number): BetVerdict {
  const amount = Math.max(0, Math.min(bet, s.stack))
  const p = pricingFor(s, amount)
  const minBet = minBetToDeny(s)
  if (amount <= 0) {
    return { result: 'short', bet: 0, equity: p.equity, required: 0, callerEv: p.equity * s.pot, cards: p.cards, allIn: false, minBet }
  }
  const required = requiredEquity(s.pot + amount, amount)
  const diff = required - p.equity
  const result: BetResult =
    minBet === null ? 'cannot' : diff >= CLOSE ? 'enough' : diff > -CLOSE ? 'close' : 'short'
  return {
    result,
    bet: amount,
    equity: p.equity,
    required,
    callerEv: callEv(p.equity, s.pot + amount, amount),
    cards: p.cards,
    allIn: p.allIn,
    minBet,
  }
}

/** Grade for the tally: borderline counts as right, because either answer is. */
export type Grade = 'right' | 'close' | 'wrong'

export function gradeCall(v: CallVerdict, answer: CallAnswer): Grade {
  if (v.best === 'either') return 'close'
  return v.best === answer ? 'right' : 'wrong'
}

export function gradeBet(v: BetVerdict): Grade {
  if (v.result === 'enough') return 'right'
  if (v.result === 'close') return 'close'
  if (v.result === 'cannot') return v.bet > 0 ? 'close' : 'wrong'
  return 'wrong'
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

class Retry extends Error {}

/** A deck you take cards from by predicate. Throws Retry when nothing fits. */
class Dealer {
  readonly used = new Uint8Array(NUM_CARDS)
  constructor(readonly rng: Rng) {}

  take(pred: (c: Card) => boolean): Card {
    const opts: Card[] = []
    for (let c = 0; c < NUM_CARDS; c++) if (!this.used[c] && pred(c)) opts.push(c)
    if (opts.length === 0) throw new Retry()
    const c = this.rng.pick(opts)
    this.used[c] = 1
    return c
  }

  card(rank: number, suitOk: (s: number) => boolean = () => true): Card {
    return this.take((c) => rankOf(c) === rank && suitOk(suitOf(c)))
  }
}

interface Built {
  drawer: [Card, Card]
  made: [Card, Card]
  /** Board cards, unordered. */
  board: Card[]
  /** Board cards that are part of the draw, for the "came on the turn" story. */
  drawBoardCards: Card[]
  /** Board card that must be the turn, when the story needs it. */
  forceTurn?: Card
  /** Acceptable next-card out counts. */
  outs: readonly number[]
  drawLabel: string
  /** Story when a draw card is the turn. */
  turnNote: (turn: Card) => string
}

const RANK_WORD = ['deuce', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace']
const RANK_PLURAL = ['deuces', 'threes', 'fours', 'fives', 'sixes', 'sevens', 'eights', 'nines', 'tens', 'jacks', 'queens', 'kings', 'aces']
const SUIT_WORD = ['club', 'diamond', 'heart', 'spade']

const ranksOf = (cards: readonly Card[]): Set<number> => new Set(cards.map(rankOf))

/**
 * A one-pair-or-better hand that is ahead of a straight or flush draw: an
 * overpair, top pair with a good kicker, or top two pair. Avoids `avoidSuit` so
 * it does not hold the draw's cards, and the ranks in `avoidRanks`.
 */
function madePairHand(d: Dealer, board: readonly Card[], avoidSuit: number | null, avoidRanks: Set<number>): [Card, Card] {
  const suitOk = (s: number) => s !== avoidSuit
  const br = [...ranksOf(board)].sort((a, b) => b - a)
  const top = br[0]!
  const roll = d.rng.next()
  if (roll < 0.35 && top < 12) {
    const r = top + 1 + d.rng.int(12 - top)
    if (!avoidRanks.has(r)) return [d.card(r, suitOk), d.card(r, suitOk)]
  }
  if (roll < 0.85 || br.length < 2) {
    const kickers = [12, 11, 10, 9].filter((k) => k !== top && !avoidRanks.has(k) && !br.includes(k))
    if (kickers.length === 0) throw new Retry()
    return [d.card(top, suitOk), d.card(d.rng.pick(kickers), suitOk)]
  }
  return [d.card(top, suitOk), d.card(br[1]!, suitOk)]
}

/** Board filler that is not in `avoid` and keeps clear of the run. */
function filler(d: Dealer, avoidRanks: Set<number>, suitOk: (s: number) => boolean, runLo = -9, runHi = -9): Card {
  return d.take((c) => {
    const r = rankOf(c)
    if (avoidRanks.has(r)) return false
    if (r >= runLo - 1 && r <= runHi + 1) return false
    return suitOk(suitOf(c))
  })
}

function buildFlush(d: Dealer, street: 'flop' | 'turn'): Built {
  const s = d.rng.int(4)
  const isS = (x: number) => x === s
  const notS = (x: number) => x !== s
  const r1 = d.rng.int(13)
  let r2 = d.rng.int(12)
  if (r2 >= r1) r2++
  const drawer: [Card, Card] = [makeCard(r1, s), makeCard(r2, s)]
  d.used[drawer[0]] = 1
  d.used[drawer[1]] = 1
  const avoid = new Set([r1, r2])
  const board: Card[] = []
  const suited: Card[] = []
  for (let i = 0; i < 2; i++) {
    const c = filler(d, avoid, isS)
    avoid.add(rankOf(c))
    board.push(c)
    suited.push(c)
  }
  const blanks = street === 'flop' ? 1 : 2
  const blankSuits: number[] = []
  for (let i = 0; i < blanks; i++) {
    const c = filler(d, avoid, (x) => notS(x) && !blankSuits.includes(x))
    avoid.add(rankOf(c))
    blankSuits.push(suitOf(c))
    board.push(c)
  }
  const made = madePairHand(d, board, s, new Set([r1, r2]))
  const nut = drawer.some((c) => rankOf(c) === 12) || (r1 === 11 && board.some((c) => rankOf(c) === 12 && suitOf(c) === s))
  return {
    drawer,
    made,
    board,
    drawBoardCards: suited,
    outs: [9],
    drawLabel: nut ? 'Nut flush draw' : 'Flush draw',
    turnNote: () => `The turn brought the second ${SUIT_WORD[s]}.`,
  }
}

/**
 * Straight draws, optionally with a flush draw on top. `missing` is null for an
 * open-ender (four in a row, both ends live) or the index of the gap inside a
 * five-card run for a gutshot.
 */
function buildStraight(d: Dealer, street: 'flop' | 'turn', gut: boolean, flush: boolean): Built {
  let run: number[]
  if (gut) {
    const lo = d.rng.int(9)
    const gap = 1 + d.rng.int(3)
    run = [0, 1, 2, 3, 4].filter((i) => i !== gap).map((i) => lo + i)
  } else {
    const lo = 1 + d.rng.int(8)
    run = [lo, lo + 1, lo + 2, lo + 3]
  }
  const runLo = run[0]!
  const runHi = run[run.length - 1]!
  // Two of the four run ranks in the drawer's hand, two on the board.
  const order = [0, 1, 2, 3]
  d.rng.shuffle(order)
  const handRanks = [run[order[0]!]!, run[order[1]!]!]
  const boardRanks = [run[order[2]!]!, run[order[3]!]!]

  const s = d.rng.int(4)
  const boardSuits: number[] = []
  const suitForBoard = flush
    ? (x: number) => x === s
    : (x: number) => !boardSuits.includes(x)

  const drawer: [Card, Card] = flush
    ? [d.card(handRanks[0]!, (x) => x === s), d.card(handRanks[1]!, (x) => x === s)]
    : (() => {
        const a = d.card(handRanks[0]!)
        const b = d.card(handRanks[1]!, (x) => x !== suitOf(a))
        return [a, b] as [Card, Card]
      })()

  const board: Card[] = []
  const runCards: Card[] = []
  for (const r of boardRanks) {
    const c = d.card(r, suitForBoard)
    boardSuits.push(suitOf(c))
    board.push(c)
    runCards.push(c)
  }
  const avoid = new Set(run)
  const extra = street === 'flop' ? 1 : 2
  // Off-suit fillers, so the only flush draw is the one the spot is about and
  // a rainbow board stays rainbow.
  const extraSuits: number[] = []
  for (let i = 0; i < extra; i++) {
    const ok = (x: number) => (flush ? x !== s && !extraSuits.includes(x) : !boardSuits.includes(x))
    const c = filler(d, avoid, ok, runLo, runHi)
    avoid.add(rankOf(c))
    boardSuits.push(suitOf(c))
    extraSuits.push(suitOf(c))
    board.push(c)
  }
  const made = madePairHand(d, board, flush ? s : null, new Set(run))
  const fd = flush ? 'Flush draw + ' : ''
  const sd = gut ? 'gutshot' : 'open-ended straight draw'
  const label = flush ? fd + sd : gut ? 'Gutshot straight draw' : 'Open-ended straight draw'
  return {
    drawer,
    made,
    board,
    drawBoardCards: runCards,
    outs: flush ? (gut ? [12] : [15]) : gut ? [4] : [8],
    drawLabel: label,
    turnNote: (t) =>
      flush
        ? `The turn ${RANK_WORD[rankOf(t)]} gave them a straight draw and the second ${SUIT_WORD[s]}.`
        : `The turn ${RANK_WORD[rankOf(t)]} gave them the straight draw.`,
  }
}

type BoatSub = 'set' | 'twoPair' | 'pairedBoard'

/**
 * A made straight or flush against a hand drawing to a full house: a set, two
 * pair, or a pocket pair once the board has paired (turn only).
 */
function buildBoat(d: Dealer, street: 'flop' | 'turn'): Built {
  const sub: BoatSub = street === 'turn' ? d.rng.pick(['set', 'twoPair', 'pairedBoard'] as const) : d.rng.pick(['set', 'twoPair'] as const)
  const madeFlush = d.rng.next() < 0.5
  const s = d.rng.int(4)
  const board: Card[] = []
  let made: [Card, Card]

  if (madeFlush) {
    const ranks = new Set<number>()
    for (let i = 0; i < 3; i++) {
      const c = d.take((c) => suitOf(c) === s && !ranks.has(rankOf(c)))
      ranks.add(rankOf(c))
      board.push(c)
    }
    made = [
      d.take((c) => suitOf(c) === s && rankOf(c) >= 8 && !ranks.has(rankOf(c))),
      d.take((c) => suitOf(c) === s && !ranks.has(rankOf(c))),
    ]
  } else {
    const lo = d.rng.int(9)
    const run = [lo, lo + 1, lo + 2, lo + 3, lo + 4]
    d.rng.shuffle(run)
    const suits: number[] = []
    for (const r of run.slice(0, 3)) {
      const c = d.card(r, (x) => !suits.includes(x))
      suits.push(suitOf(c))
      board.push(c)
    }
    made = [d.card(run[3]!), d.card(run[4]!)]
  }

  const notS = (x: number) => !madeFlush || x !== s
  const flopRanks = board.map(rankOf)
  let drawer: [Card, Card]
  let label: string
  let outs: number[]
  let forceTurn: Card | undefined

  if (sub === 'set') {
    const r = d.rng.pick(flopRanks)
    drawer = [d.card(r, notS), d.card(r, notS)]
    label = `Set of ${RANK_PLURAL[r]}, drawing to a full house`
    outs = street === 'flop' ? [7] : [10]
  } else if (sub === 'twoPair') {
    const two = [...flopRanks]
    d.rng.shuffle(two)
    drawer = [d.card(two[0]!, notS), d.card(two[1]!, notS)]
    label = 'Two pair, drawing to a full house'
    outs = [4]
  } else {
    const r = d.rng.pick(flopRanks)
    const pairing = d.card(r, notS)
    forceTurn = pairing
    board.push(pairing)
    const avoid = ranksOf([...board, ...made])
    const pp = d.take((c) => !avoid.has(rankOf(c)) && notS(suitOf(c)))
    drawer = [pp, d.card(rankOf(pp), notS)]
    label = `Pocket ${RANK_PLURAL[rankOf(pp)]} on a paired board, drawing to a full house`
    outs = [4]
  }

  if (street === 'turn' && sub !== 'pairedBoard') {
    const avoid = ranksOf([...board, ...made, ...drawer])
    board.push(d.take((c) => !avoid.has(rankOf(c)) && notS(suitOf(c))))
  }

  return {
    drawer,
    made,
    board,
    drawBoardCards: [],
    forceTurn,
    outs,
    drawLabel: label,
    turnNote: (t) => `The board paired on the turn: another ${RANK_WORD[rankOf(t)]}.`,
  }
}

function build(d: Dealer, draw: DrawKind, street: 'flop' | 'turn'): Built {
  switch (draw) {
    case 'flush':
      return buildFlush(d, street)
    case 'oesd':
      return buildStraight(d, street, false, false)
    case 'gutshot':
      return buildStraight(d, street, true, false)
    case 'combo':
      return buildStraight(d, street, d.rng.next() < 0.3, true)
    case 'boat':
      return buildBoat(d, street)
  }
}

/** A pot size a live game produces: round, and bigger on the turn. */
function potFor(rng: Rng, street: 'flop' | 'turn'): number {
  const choices = street === 'flop' ? [20, 25, 30, 40, 45, 50, 60, 75, 80, 100, 120] : [40, 50, 60, 80, 90, 100, 120, 150, 180, 200, 250]
  return rng.pick(choices)
}

/**
 * The bet faced on the calling side. Drawn around the break-even so the answers
 * split roughly evenly between call and fold: a drill where folding is always
 * right teaches nothing except to fold.
 */
function facingBetFor(rng: Rng, equity: number, pot: number): number {
  // Between one and twelve points either side of break-even, so a few spots are
  // borderline and most have a right answer.
  const offset = (0.01 + rng.next() * 0.11) * (rng.next() < 0.5 ? -1 : 1)
  const target = Math.min(0.46, Math.max(0.04, equity + offset))
  const raw = (target * pot) / (1 - 2 * target)
  return Math.max(2, roundToChips(raw))
}

export function makePostflopSpot(seed: number, side: Side, street: 'flop' | 'turn', draw: DrawKind): PostflopSpot {
  const rng = makeRng(seed)
  for (let attempt = 0; attempt < 4000; attempt++) {
    const d = new Dealer(rng)
    let b: Built
    try {
      b = build(d, draw, street)
    } catch (e) {
      if (e instanceof Retry) continue
      throw e
    }
    const n = street === 'flop' ? 3 : 4
    if (b.board.length !== n) continue

    // Board order. The turn is the forced card, or half the time a draw card so
    // the draw arrived on the turn, otherwise a card that is not part of it.
    let board = [...b.board]
    let turnNote: string | null = null
    if (street === 'turn') {
      let turn: Card | undefined = b.forceTurn
      if (turn === undefined && b.drawBoardCards.length > 0 && rng.next() < 0.5) turn = rng.pick(b.drawBoardCards)
      if (turn === undefined) {
        const blanks = board.filter((c) => !b.drawBoardCards.includes(c))
        turn = blanks.length ? rng.pick(blanks) : board[3]!
      } else {
        turnNote = b.turnNote(turn)
      }
      board = board.filter((c) => c !== turn)
      rng.shuffle(board)
      board.push(turn)
    } else {
      rng.shuffle(board)
    }

    // The made hand must be ahead now, and the out count what the label says.
    const madeNow = evaluate([...b.made, ...board])
    const drawNow = evaluate([...b.drawer, ...board])
    if (madeNow <= drawNow) continue
    const math = drawMath(b.drawer, b.made, board)
    if (!b.outs.includes(math.outs.length) || math.splits.length > 0) continue

    const pot = potFor(rng, street)
    // Usually deep. One flop in four is short enough that the bet is all in,
    // which is the spot where the caller sees both cards.
    const short = street === 'flop' && rng.next() < 0.25
    const stack = short ? roundToChips(pot * (0.6 + rng.next() * 0.7)) : roundToChips(pot * (3 + rng.next() * 4))

    let facing = 0
    if (side === 'call') facing = short ? stack : Math.min(stack, facingBetFor(rng, math.eqOne, pot))

    const hero = side === 'bet' ? b.made : b.drawer
    const villain = side === 'bet' ? b.drawer : b.made
    return {
      type: 'postflop',
      seed,
      side,
      street,
      draw,
      drawLabel: b.drawLabel,
      madeLabel: describeMade(b.made, board),
      hero,
      villain,
      board,
      turnNote,
      pot,
      stack,
      facing,
      math,
    }
  }
  throw new Error(`could not build a ${draw} spot on the ${street} from seed ${seed}`)
}

/** "Top pair, ace kicker", "Overpair, queens", "Flush, king high". */
export function describeMade(made: readonly Card[], board: readonly Card[]): string {
  const score = evaluate([...made, ...board])
  const cat = score >> 20
  if (cat === 1) {
    const pr = (score >> 16) & 0xf
    const top = Math.max(...board.map(rankOf))
    const mr = made.map(rankOf)
    if (mr[0] === mr[1] && pr > top) return `Overpair, ${RANK_PLURAL[pr]}`
    if (pr === top) {
      const kicker = mr.find((r) => r !== pr) ?? pr
      return `Top pair, ${RANK_WORD[kicker]} kicker`
    }
  }
  if (cat === 2) {
    const sorted = [...new Set(board.map(rankOf))].sort((a, b) => b - a)
    const hi = (score >> 16) & 0xf
    const lo = (score >> 12) & 0xf
    if (hi === sorted[0] && lo === sorted[1]) return `Top two pair, ${RANK_PLURAL[hi]} and ${RANK_PLURAL[lo]}`
  }
  return describeScore(score).replace(/^(\w)/, (m) => m.toUpperCase())
}

// ---------------------------------------------------------------------------
// Preflop
// ---------------------------------------------------------------------------

const PREFLOP_BB = 2
const PREFLOP_SB = 1

const POS_NAME: Record<string, string> = {
  UTG: 'under the gun',
  HJ: 'the hijack',
  CO: 'the cutoff',
  BTN: 'the button',
  SB: 'the small blind',
  BB: 'the big blind',
}

/** A random starting hand, combo weighted so suited and pairs come up as often as they are dealt. */
function randomHand(rng: Rng): [Card, Card] {
  const c1 = rng.int(52)
  let c2 = rng.int(51)
  if (c2 >= c1) c2++
  return [c1, c2]
}

function classNameOf(a: Card, b: Card): string {
  return CLASS_INFO[classOfCombo(comboIndex(a, b))]!.name
}

/**
 * A shove to call or fold. Two shapes: defending the big blind against an open
 * shove, and having opened only to be re-shoved on. The hand is chosen so its
 * equity lands near the price, which is where the decision is worth practising.
 */
export function makePreflopSpot(seed: number): PreflopSpot {
  const rng = makeRng(seed)
  const reshove = rng.next() < 0.45
  let story: string
  let pot: number
  let toCall: number
  let pct: number

  if (!reshove) {
    const villainPos = rng.pick(['UTG', 'HJ', 'CO', 'BTN', 'SB'])
    const shoveBb = rng.pick([10, 12, 15, 18, 20, 25, 30])
    pct = villainPos === 'UTG' ? rng.pick([6, 9]) : villainPos === 'HJ' ? rng.pick([9, 12]) : rng.pick([15, 20, 30, 40])
    const shove = shoveBb * PREFLOP_BB
    pot = shove + PREFLOP_BB + (villainPos === 'SB' ? 0 : PREFLOP_SB)
    toCall = shove - PREFLOP_BB
    story = `You are in the big blind. Everyone folds to ${POS_NAME[villainPos]}, who moves all in for ${shoveBb}bb ($${shove}).`
  } else {
    const heroPos = rng.pick(['HJ', 'CO', 'BTN'])
    const later = heroPos === 'HJ' ? ['CO', 'BTN', 'SB', 'BB'] : heroPos === 'CO' ? ['BTN', 'SB', 'BB'] : ['SB', 'BB']
    const villainPos = rng.pick(later)
    const open = 3 * PREFLOP_BB
    const shoveBb = rng.pick([20, 25, 30, 40])
    pct = rng.pick([5, 7, 10, 14])
    const shove = shoveBb * PREFLOP_BB
    const deadBlinds = villainPos === 'SB' ? PREFLOP_BB : villainPos === 'BB' ? PREFLOP_SB : PREFLOP_SB + PREFLOP_BB
    pot = open + shove + deadBlinds
    toCall = shove - open
    story = `You open to $${open} from ${POS_NAME[heroPos]}. ${cap(POS_NAME[villainPos]!)} moves all in for ${shoveBb}bb ($${shove}). Everyone else folds.`
  }

  const range = topPercent(pct)
  const required = requiredEquity(pot, toCall)
  const quick = (h: [Card, Card], trials: number, s: number) =>
    equityVsRange(h, expandToCombos(range, blockersFrom(h)), [], { trials, seed: s }).equity

  let best: [Card, Card] = randomHand(rng)
  let bestGap = Infinity
  const window = 0.02 + rng.next() * 0.08
  for (let i = 0; i < 40; i++) {
    const h = randomHand(rng)
    const gap = Math.abs(quick(h, 2500, seed + i) - required)
    if (gap < bestGap) {
      best = h
      bestGap = gap
    }
    if (gap < window && gap > 0.005) break
  }
  const equity = quick(best, 40_000, seed ^ 0x5bd1e995)

  return {
    type: 'preflop',
    seed,
    side: 'call',
    street: 'preflop',
    draw: null,
    hero: best,
    heroClass: classNameOf(best[0], best[1]),
    villainRange: range,
    rangePercent: pct,
    story,
    pot,
    toCall,
    bb: PREFLOP_BB,
    equity,
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// ---------------------------------------------------------------------------
// Choosing the next spot
// ---------------------------------------------------------------------------

export interface DrillOptions {
  sides: readonly Side[]
  streets: readonly DrillStreet[]
  draws: readonly DrawKind[]
}

/**
 * The next spot under the user's filters. Preflop is calling only, since the
 * betting side of a preflop all in is a different drill. Falls back to a flop
 * spot if the filters leave nothing to deal.
 */
export function nextSpot(seed: number, opts: DrillOptions): Spot {
  const rng = makeRng(seed ^ 0x9e3779b9)
  const combos: { side: Side; street: DrillStreet }[] = []
  for (const side of opts.sides) {
    for (const street of opts.streets) {
      if (street === 'preflop' && side === 'bet') continue
      if (street !== 'preflop' && opts.draws.length === 0) continue
      combos.push({ side, street })
    }
  }
  if (combos.length === 0) combos.push({ side: opts.sides[0] ?? 'call', street: 'flop' })
  const pick = rng.pick(combos)
  if (pick.street === 'preflop') return makePreflopSpot(seed)
  const draw = opts.draws.length ? rng.pick(opts.draws) : 'flush'
  return makePostflopSpot(seed, pick.side, pick.street, draw)
}

/** Bet sizes offered on the betting side, as fractions of the pot. */
export const BET_FRACTIONS: readonly { label: string; f: number }[] = [
  { label: '¼', f: 0.25 },
  { label: '⅓', f: 1 / 3 },
  { label: '½', f: 0.5 },
  { label: '⅔', f: 2 / 3 },
  { label: '¾', f: 0.75 },
  { label: 'Pot', f: 1 },
  { label: '1.5×', f: 1.5 },
]

export const betForFraction = (pot: number, f: number): number => Math.max(1, roundToChips(pot * f))
