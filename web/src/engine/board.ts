/**
 * Board analysis: per-combo hand strength, made-hand category, draw flags and
 * board texture. Computed once per (board, blockers) and cached, because every
 * bot decision and every true-range update reads it 1326 times.
 *
 * `strength` is the fraction of all other unblocked combos this combo beats on
 * this board. It is a hand-vs-random-hand measure, deliberately not a
 * hand-vs-villain-range measure: it is the cheap, stable signal the bots bucket
 * on, and keeping it range independent is what makes bot behaviour a pure
 * function of its own cards and the public board.
 */

import { rankOf, suitOf, type Card } from './cards'
import { evaluate, Category, STRAIGHT_TABLE } from './evaluator'
import { NUM_COMBOS, COMBO_HI, COMBO_LO, type ComboIndex } from './hand-classes'
import type { Blockers } from './range'

export type Bucket =
  | 'air'
  | 'weakDraw'
  | 'strongDraw'
  | 'weakPair'
  | 'midPair'
  | 'topPair'
  | 'overpair'
  | 'twoPairPlus'
  | 'nuts'

export const BUCKETS: readonly Bucket[] = [
  'air',
  'weakDraw',
  'strongDraw',
  'weakPair',
  'midPair',
  'topPair',
  'overpair',
  'twoPairPlus',
  'nuts',
]

const BUCKET_ID: Record<Bucket, number> = {
  air: 0,
  weakDraw: 1,
  strongDraw: 2,
  weakPair: 3,
  midPair: 4,
  topPair: 5,
  overpair: 6,
  twoPairPlus: 7,
  nuts: 8,
}

export type PairKind = 'none' | 'overpair' | 'top' | 'middle' | 'bottom' | 'under'

const PAIR_KINDS: readonly PairKind[] = ['none', 'overpair', 'top', 'middle', 'bottom', 'under']

/** Draw flag bits, packed into one byte per combo. */
export const enum DrawFlag {
  FlushDraw = 1,
  OESD = 2,
  Gutshot = 4,
  BackdoorFlush = 8,
  TwoOvercards = 16,
  OneOvercard = 32,
}

export interface BoardTexture {
  paired: boolean
  trips: boolean
  monotone: boolean
  twoTone: boolean
  rainbow: boolean
  /** 0 = disconnected, 1 = maximally straighty */
  connected: number
  /** rank index of the highest board card */
  highCard: number
  /** highest board card is a nine or lower */
  lowBoard: boolean
  /** composite 0 (dry) .. 1 (wet); drives fold-frequency adjustments */
  wetness: number
}

export interface BoardAnalysis {
  board: readonly Card[]
  street: 'flop' | 'turn' | 'river'
  texture: BoardTexture
  /** true if the combo is unavailable (uses a blocked or board card) */
  blocked: Uint8Array
  /** raw evaluator score, 0 when blocked */
  scores: Int32Array
  /** fraction of unblocked combos beaten, ties counted as half */
  strength: Float32Array
  /** Bucket id per combo, see BUCKETS */
  bucket: Uint8Array
  /** DrawFlag bitfield per combo */
  draws: Uint8Array
  /** PairKind id per combo, see PAIR_KINDS */
  pairKind: Uint8Array
  /** evaluator Category per combo */
  category: Uint8Array
  /** 1 when the hole cards add something beyond what the board gives everyone */
  contributes: Uint8Array
  /** number of unblocked combos */
  available: number
}

export const bucketOf = (a: BoardAnalysis, c: ComboIndex): Bucket => BUCKETS[a.bucket[c]!]!
export const pairKindOf = (a: BoardAnalysis, c: ComboIndex): PairKind => PAIR_KINDS[a.pairKind[c]!]!
export const hasDraw = (a: BoardAnalysis, c: ComboIndex, f: DrawFlag): boolean =>
  (a.draws[c]! & f) !== 0

/** Number of distinct ranks that would complete a straight for this rank mask. */
function straightOuts(mask: number): number {
  if (STRAIGHT_TABLE[mask]! !== 0) return 0 // already made
  let n = 0
  for (let r = 0; r < 13; r++) {
    if (mask & (1 << r)) continue
    if (STRAIGHT_TABLE[mask | (1 << r)]! !== 0) n++
  }
  return n
}

function analyseTexture(board: readonly Card[]): BoardTexture {
  const rankCount = new Uint8Array(13)
  const suitCount = new Uint8Array(4)
  let rankMask = 0
  let highCard = 0
  for (const c of board) {
    const r = rankOf(c)
    rankCount[r]!++
    suitCount[suitOf(c)]!++
    rankMask |= 1 << r
    if (r > highCard) highCard = r
  }
  let maxRank = 0
  for (let r = 0; r < 13; r++) if (rankCount[r]! > maxRank) maxRank = rankCount[r]!
  let maxSuit = 0
  for (let s = 0; s < 4; s++) if (suitCount[s]! > maxSuit) maxSuit = suitCount[s]!

  // Straightiness: the most board ranks sitting inside a single five-card
  // straight window. Three of a window already on the board means two hole
  // cards complete it, which is what makes a board play wet.
  let bestWindow = 0
  for (let low = 0; low <= 9; low++) {
    // Windows are A2345 (low = -1, handled as the ace wrap) through TJQKA.
    let count = 0
    for (let k = 0; k < 5; k++) if (rankMask & (1 << (low + k))) count++
    if (count > bestWindow) bestWindow = count
  }
  {
    // The wheel window: A,2,3,4,5.
    let count = (rankMask & (1 << 12)) !== 0 ? 1 : 0
    for (let k = 0; k < 4; k++) if (rankMask & (1 << k)) count++
    if (count > bestWindow) bestWindow = count
  }
  const connected = Math.min(1, Math.max(0, (bestWindow - 1) / 2))

  const paired = maxRank >= 2
  const trips = maxRank >= 3
  const monotone = maxSuit >= board.length && board.length >= 3
  const twoTone = !monotone && maxSuit >= 2
  const n = board.length
  const flushiness =
    maxSuit >= 5 ? 1 : maxSuit === 4 ? 0.8 : maxSuit === 3 ? (n === 3 ? 0.8 : 0.5) : maxSuit === 2 ? (n === 3 ? 0.3 : 0.15) : 0
  const wetness = Math.min(1, 0.55 * flushiness + 0.45 * connected + (paired ? 0.1 : 0))

  return {
    paired,
    trips,
    monotone,
    twoTone,
    rainbow: maxSuit <= 1,
    connected,
    highCard,
    lowBoard: highCard <= 7, // nine or lower (index 7 = nine)
    wetness,
  }
}

const cache = new Map<string, BoardAnalysis>()

function cacheKey(board: readonly Card[], blockers?: Blockers): string {
  let k = board.join(',')
  if (blockers) {
    k += '|'
    for (let i = 0; i < 52; i++) if (blockers[i]) k += i + '.'
  }
  return k
}

/** Analyse a 3, 4 or 5 card board. Results are cached; do not mutate them. */
export function analyseBoard(board: readonly Card[], blockers?: Blockers): BoardAnalysis {
  const key = cacheKey(board, blockers)
  const hit = cache.get(key)
  if (hit) return hit
  const a = computeBoard(board, blockers)
  if (cache.size > 64) cache.clear()
  cache.set(key, a)
  return a
}

export function clearBoardCache(): void {
  cache.clear()
}

function computeBoard(board: readonly Card[], blockers?: Blockers): BoardAnalysis {
  const n = board.length
  if (n < 3 || n > 5) throw new Error(`analyseBoard expects 3..5 cards, got ${n}`)
  const street = n === 3 ? 'flop' : n === 4 ? 'turn' : 'river'
  const texture = analyseTexture(board)

  const dead = new Uint8Array(52)
  for (const c of board) dead[c] = 1
  if (blockers) for (let i = 0; i < 52; i++) if (blockers[i]) dead[i] = 1

  let boardRankMask = 0
  const boardSuitCount = new Uint8Array(4)
  let boardHigh = 0
  let boardLow = 12
  for (const c of board) {
    boardRankMask |= 1 << rankOf(c)
    boardSuitCount[suitOf(c)]!++
    if (rankOf(c) > boardHigh) boardHigh = rankOf(c)
    if (rankOf(c) < boardLow) boardLow = rankOf(c)
  }

  const blocked = new Uint8Array(NUM_COMBOS)
  const scores = new Int32Array(NUM_COMBOS)
  const strength = new Float32Array(NUM_COMBOS)
  const bucket = new Uint8Array(NUM_COMBOS)
  const draws = new Uint8Array(NUM_COMBOS)
  const pairKind = new Uint8Array(NUM_COMBOS)
  const category = new Uint8Array(NUM_COMBOS)
  const contributesFlags = new Uint8Array(NUM_COMBOS)

  const seven = new Array<Card>(n + 2)
  for (let i = 0; i < n; i++) seven[i + 2] = board[i]!

  let available = 0
  for (let ci = 0; ci < NUM_COMBOS; ci++) {
    const hiCard = COMBO_HI[ci]!
    const loCard = COMBO_LO[ci]!
    if (dead[hiCard] || dead[loCard]) {
      blocked[ci] = 1
      continue
    }
    available++
    seven[0] = hiCard
    seven[1] = loCard
    const sc = evaluate(seven)
    scores[ci] = sc
    const cat = sc >> 20
    category[ci] = cat

    // Draw flags (river has no draws).
    let flags = 0
    const rA = rankOf(hiCard)
    const rB = rankOf(loCard)
    const sA = suitOf(hiCard)
    const sB = suitOf(loCard)
    if (street !== 'river' && cat < Category.Flush) {
      const suitedA = boardSuitCount[sA]! + 1 + (sA === sB ? 1 : 0)
      const suitedB = sA === sB ? suitedA : boardSuitCount[sB]! + 1
      const best = Math.max(suitedA, suitedB)
      if (best === 4) flags |= DrawFlag.FlushDraw
      else if (best === 3 && street === 'flop') flags |= DrawFlag.BackdoorFlush
    }
    if (street !== 'river' && cat < Category.Straight) {
      const outs = straightOuts(boardRankMask | (1 << rA) | (1 << rB))
      if (outs >= 2) flags |= DrawFlag.OESD
      else if (outs === 1) flags |= DrawFlag.Gutshot
    }
    const overs = (rA > boardHigh ? 1 : 0) + (rB > boardHigh ? 1 : 0)
    if (overs === 2) flags |= DrawFlag.TwoOvercards
    else if (overs === 1) flags |= DrawFlag.OneOvercard
    draws[ci] = flags

    /**
     * What this hand contributes beyond the board.
     *
     * On a paired board every player holds the board's pair: on A-A-8 a king-five
     * "has a pair of aces" exactly as everyone does, and on a trips board everyone
     * "has trips". Judging the bucket from the seven-card category alone therefore
     * labelled air as a made hand, and since the fold frequency for a made hand is
     * near zero the bots became unfoldable on those boards. That is what had the
     * scorer recommending bets twenty times the pot: nobody ever folded to them.
     */
    const pocket = rA === rB
    const aOnBoard = (boardRankMask & (1 << rA)) !== 0
    const bOnBoard = (boardRankMask & (1 << rB)) !== 0
    const contributes = pocket || aOnBoard || bOnBoard
    contributesFlags[ci] = contributes ? 1 : 0

    // Relative pair strength, measured on the pair this hand actually owns.
    let pk: PairKind = 'none'
    if (cat === Category.Pair && contributes) {
      const ownPairRank = pocket ? rA : aOnBoard ? rA : rB
      if (pocket) {
        pk = ownPairRank > boardHigh ? 'overpair' : ownPairRank < boardLow ? 'under' : 'middle'
      } else if (ownPairRank === boardHigh) pk = 'top'
      else if (ownPairRank === boardLow) pk = 'bottom'
      else pk = 'middle'
    }
    pairKind[ci] = PAIR_KINDS.indexOf(pk)
  }

  // Strength percentiles from the score distribution.
  const order: number[] = []
  for (let ci = 0; ci < NUM_COMBOS; ci++) if (!blocked[ci]) order.push(ci)
  order.sort((a, b) => scores[a]! - scores[b]!)
  let i = 0
  while (i < order.length) {
    let j = i
    while (j + 1 < order.length && scores[order[j + 1]!]! === scores[order[i]!]!) j++
    // Combos strictly beaten = i, tied = (j - i + 1); ties count half.
    const beaten = i + (j - i) / 2
    const pct = order.length > 1 ? beaten / (order.length - 1) : 1
    for (let k = i; k <= j; k++) strength[order[k]!] = pct
    i = j + 1
  }

  // Bucket assignment.
  for (let ci = 0; ci < NUM_COMBOS; ci++) {
    if (blocked[ci]) continue
    bucket[ci] = BUCKET_ID[
      assignBucket(category[ci]!, strength[ci]!, PAIR_KINDS[pairKind[ci]!]!, draws[ci]!, contributesFlags[ci] === 1)
    ]
  }

  return {
    board,
    street,
    texture,
    blocked,
    scores,
    strength,
    bucket,
    draws,
    pairKind,
    category,
    contributes: contributesFlags,
    available,
  }
}

function assignBucket(
  cat: number,
  strength: number,
  pk: PairKind,
  flags: number,
  contributes: boolean,
): Bucket {
  // A big category still has to be backed by what the hand actually beats. On a
  // paired or trips board the category is inflated for everyone, so strength is
  // the arbiter and a hand that beats little falls through to be judged on its
  // own merits.
  if (cat >= Category.TwoPair && contributes) {
    if (strength >= 0.93) return 'nuts'
    if (strength >= 0.7) return 'twoPairPlus'
  } else if (cat >= Category.TwoPair && strength >= 0.97) {
    // The board alone is a monster and everyone shares it, so only the very top of
    // the distribution, which means the best kicker, counts as one.
    return 'nuts'
  }

  if (cat === Category.Pair && contributes) {
    switch (pk) {
      case 'overpair':
        return 'overpair'
      case 'top':
        return 'topPair'
      case 'middle':
        return 'midPair'
      default:
        return 'weakPair'
    }
  }

  // No pair of its own: draws first, then how much of the field it beats. A good
  // kicker on a paired board plays like a weak made hand, which is what it is.
  if (flags & (DrawFlag.FlushDraw | DrawFlag.OESD)) return 'strongDraw'
  if (flags & (DrawFlag.Gutshot | DrawFlag.BackdoorFlush | DrawFlag.TwoOvercards)) return 'weakDraw'
  return strength >= 0.55 ? 'weakPair' : 'air'
}
