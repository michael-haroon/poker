/**
 * The 169 canonical starting-hand classes, the 1326 specific combos, and the
 * mappings between them. Port of engine/ranges.py, with the same class ordering
 * as all_169_hands() so the Python research data lines up index for index.
 *
 * Combo indexing is the triangular pairing index: for cards hi > lo,
 *   comboIndex = hi * (hi - 1) / 2 + lo
 * which enumerates all C(52,2) = 1326 unordered pairs exactly once.
 */

import { RANKS_HI, RANK_CHARS, makeCard, rankOf, suitOf, type Card } from './cards'

export const NUM_CLASSES = 169
export const NUM_COMBOS = 1326

export type ClassIndex = number // 0..168
export type ComboIndex = number // 0..1325

/** Rank index (0 = deuce .. 12 = ace) for a character in RANKS_HI order. */
const rankIndexOfChar = (ch: string): number => RANK_CHARS.indexOf(ch)

function buildClassNames(): string[] {
  const out: string[] = []
  for (let i = 0; i < 13; i++) {
    for (let j = 0; j < 13; j++) {
      const r1 = RANKS_HI[i]!
      const r2 = RANKS_HI[j]!
      if (i === j) out.push(r1 + r2)
      else if (i < j) {
        out.push(r1 + r2 + 's')
        out.push(r1 + r2 + 'o')
      }
    }
  }
  return out
}

/** e.g. "AA", "AKs", "AKo", ... 169 entries. */
export const HAND_CLASSES: readonly string[] = buildClassNames()

export const CLASS_INDEX: Readonly<Record<string, ClassIndex>> = (() => {
  const m: Record<string, ClassIndex> = {}
  HAND_CLASSES.forEach((h, i) => (m[h] = i))
  return m
})()

export function classIndexOf(name: string): ClassIndex {
  const i = CLASS_INDEX[name]
  if (i === undefined) throw new Error(`unknown hand class: ${JSON.stringify(name)}`)
  return i
}

export type ClassKind = 'pair' | 'suited' | 'offsuit'

export interface ClassInfo {
  index: ClassIndex
  name: string
  kind: ClassKind
  /** high and low rank indices (0 = deuce .. 12 = ace); equal for pairs */
  hiRank: number
  loRank: number
  /** number of specific combos: 6 pairs, 4 suited, 12 offsuit */
  comboCount: number
  /** 13x13 grid position: pairs on the diagonal, suited above, offsuit below */
  row: number
  col: number
  /** rank gap: 0 for pairs and connectors of adjacent rank is 1 */
  gap: number
}

export const CLASS_INFO: readonly ClassInfo[] = HAND_CLASSES.map((name, index) => {
  const a = rankIndexOfChar(name[0]!)
  const b = rankIndexOfChar(name[1]!)
  const hiRank = Math.max(a, b)
  const loRank = Math.min(a, b)
  const kind: ClassKind = name.length === 2 ? 'pair' : name[2] === 's' ? 'suited' : 'offsuit'
  const comboCount = kind === 'pair' ? 6 : kind === 'suited' ? 4 : 12
  // Grid rows/cols index RANKS_HI (0 = ace .. 12 = deuce).
  const hiGrid = 12 - hiRank
  const loGrid = 12 - loRank
  const row = kind === 'offsuit' ? loGrid : hiGrid
  const col = kind === 'offsuit' ? hiGrid : loGrid
  return { index, name, kind, hiRank, loRank, comboCount, row, col, gap: hiRank - loRank }
})

/** comboIndex for two distinct cards, in either order. */
export function comboIndex(c1: Card, c2: Card): ComboIndex {
  const hi = c1 > c2 ? c1 : c2
  const lo = c1 > c2 ? c2 : c1
  return ((hi * (hi - 1)) >> 1) + lo
}

export const COMBO_HI = new Uint8Array(NUM_COMBOS)
export const COMBO_LO = new Uint8Array(NUM_COMBOS)
export const CLASS_OF_COMBO = new Uint8Array(NUM_COMBOS)

/** COMBOS_OF_CLASS[classIndex] = the 4/6/12 combo indices of that class. */
export const COMBOS_OF_CLASS: readonly Uint16Array[] = (() => {
  const lists: number[][] = Array.from({ length: NUM_CLASSES }, () => [])
  for (let hi = 1; hi < 52; hi++) {
    for (let lo = 0; lo < hi; lo++) {
      const idx = ((hi * (hi - 1)) >> 1) + lo
      COMBO_HI[idx] = hi
      COMBO_LO[idx] = lo
      const rHi = rankOf(hi)
      const rLo = rankOf(lo)
      const highRank = Math.max(rHi, rLo)
      const lowRank = Math.min(rHi, rLo)
      let name: string
      if (rHi === rLo) {
        name = RANK_CHARS[highRank]! + RANK_CHARS[highRank]!
      } else {
        const suited = suitOf(hi) === suitOf(lo)
        name = RANK_CHARS[highRank]! + RANK_CHARS[lowRank]! + (suited ? 's' : 'o')
      }
      const ci = classIndexOf(name)
      CLASS_OF_COMBO[idx] = ci
      lists[ci]!.push(idx)
    }
  }
  return lists.map((l) => Uint16Array.from(l))
})()

/** Sanity: every class has its expected combo count. */
for (let i = 0; i < NUM_CLASSES; i++) {
  if (COMBOS_OF_CLASS[i]!.length !== CLASS_INFO[i]!.comboCount) {
    throw new Error(`combo count mismatch for ${HAND_CLASSES[i]}`)
  }
}

export const classOfCombo = (combo: ComboIndex): ClassIndex => CLASS_OF_COMBO[combo]!
export const comboCards = (combo: ComboIndex): [Card, Card] => [COMBO_HI[combo]!, COMBO_LO[combo]!]
export const formatCombo = (combo: ComboIndex): string => {
  const r = (c: Card) => RANK_CHARS[rankOf(c)]! + 'cdhs'[suitOf(c)]!
  return r(COMBO_HI[combo]!) + r(COMBO_LO[combo]!)
}

/** Expand a class name into its specific combos. Port of hand_to_combos(). */
export function handToCombos(name: string): Uint16Array {
  return COMBOS_OF_CLASS[classIndexOf(name)]!
}

/**
 * One representative combo per class, suit-symmetric. Port of canonical_combo():
 * pairs take the two lowest suits, suited hands share a suit, offsuit hands
 * take two different suits.
 */
export function canonicalCombo(name: string): [Card, Card] {
  const info = CLASS_INFO[classIndexOf(name)]!
  if (info.kind === 'pair') return [makeCard(info.hiRank, 3), makeCard(info.hiRank, 2)]
  if (info.kind === 'suited') return [makeCard(info.hiRank, 3), makeCard(info.loRank, 3)]
  return [makeCard(info.hiRank, 3), makeCard(info.loRank, 2)]
}

/** Parse a range string like "AA,KK,AKs,QJs+,77-JJ,A2s+" into class indices. */
export function parseClassList(spec: string): ClassIndex[] {
  const out = new Set<ClassIndex>()
  for (const rawTok of spec.split(/[,\s]+/)) {
    const tok = rawTok.trim()
    if (!tok) continue
    if (tok.toUpperCase() === 'ALL') {
      for (let i = 0; i < NUM_CLASSES; i++) out.add(i)
      continue
    }
    if (tok.includes('-')) {
      const [a, b] = tok.split('-') as [string, string]
      for (const i of expandRange(a, b)) out.add(i)
      continue
    }
    if (tok.endsWith('+')) {
      for (const i of expandPlus(tok.slice(0, -1))) out.add(i)
      continue
    }
    out.add(classIndexOf(normaliseName(tok)))
  }
  return [...out].sort((a, b) => a - b)
}

function normaliseName(tok: string): string {
  const t = tok.trim()
  const r1 = t[0]!.toUpperCase()
  const r2 = t[1]!.toUpperCase()
  const suffix = t.length > 2 ? t[2]!.toLowerCase() : ''
  const a = rankIndexOfChar(r1)
  const b = rankIndexOfChar(r2)
  if (a < 0 || b < 0) throw new Error(`unknown hand class: ${JSON.stringify(tok)}`)
  const hiChar = RANK_CHARS[Math.max(a, b)]!
  const loChar = RANK_CHARS[Math.min(a, b)]!
  if (a === b) return hiChar + loChar
  if (suffix !== 's' && suffix !== 'o') throw new Error(`need s or o suffix: ${JSON.stringify(tok)}`)
  return hiChar + loChar + suffix
}

/** "77+" -> 77..AA; "A2s+" -> A2s..AKs; "KTo+" -> KTo..KQo. */
function expandPlus(base: string): ClassIndex[] {
  const name = normaliseName(base)
  const info = CLASS_INFO[classIndexOf(name)]!
  const out: ClassIndex[] = []
  if (info.kind === 'pair') {
    for (let r = info.hiRank; r <= 12; r++) out.push(classIndexOf(RANK_CHARS[r]! + RANK_CHARS[r]!))
    return out
  }
  const suffix = info.kind === 'suited' ? 's' : 'o'
  for (let lo = info.loRank; lo < info.hiRank; lo++) {
    out.push(classIndexOf(RANK_CHARS[info.hiRank]! + RANK_CHARS[lo]! + suffix))
  }
  return out
}

/** "77-JJ" -> 77,88,99,TT,JJ; "A2s-A5s" -> A2s..A5s. */
function expandRange(aRaw: string, bRaw: string): ClassIndex[] {
  const a = CLASS_INFO[classIndexOf(normaliseName(aRaw))]!
  const b = CLASS_INFO[classIndexOf(normaliseName(bRaw))]!
  if (a.kind !== b.kind) throw new Error(`range endpoints differ in kind: ${aRaw}-${bRaw}`)
  const out: ClassIndex[] = []
  if (a.kind === 'pair') {
    const lo = Math.min(a.hiRank, b.hiRank)
    const hi = Math.max(a.hiRank, b.hiRank)
    for (let r = lo; r <= hi; r++) out.push(classIndexOf(RANK_CHARS[r]! + RANK_CHARS[r]!))
    return out
  }
  if (a.hiRank !== b.hiRank) throw new Error(`range endpoints need the same high card: ${aRaw}-${bRaw}`)
  const suffix = a.kind === 'suited' ? 's' : 'o'
  const lo = Math.min(a.loRank, b.loRank)
  const hi = Math.max(a.loRank, b.loRank)
  for (let r = lo; r <= hi; r++) {
    out.push(classIndexOf(RANK_CHARS[a.hiRank]! + RANK_CHARS[r]! + suffix))
  }
  return out
}
