/**
 * Section 5 of the session review builds a tight-passive check-raising range on
 * K-7-2 rainbow by hand -- sets 9 combos, K7 two pair 9, overpairs 18, AK 12,
 * "roughly 48 combinations" -- and states T6s has 29% equity against it. Check
 * that arithmetic with the verified equity engine.
 */
import { parseCards, type Card } from '../src/engine/cards'
import { equityVsRange } from '../src/engine/equity'
import { blockersFrom, expandToCombos, rangeFrom, comboCount } from '../src/engine/range'

const hero = parseCards('Ts6h') as [Card, Card]
const board = parseCards('Kh7d2c')
const blockers = blockersFrom(hero, board)

const parts: [string, string][] = [
  ['sets only (KK, 77, 22)', 'KK, 77, 22'],
  ['two pair only (K7)', 'K7s, K7o'],
  ['overpairs only (AA, QQ, JJ)', 'AA, QQ, JJ'],
  ['AK only', 'AKs, AKo'],
  ['the full 48-combo range', 'KK, 77, 22, K7s, K7o, AA, QQ, JJ, AKs, AKo'],
]

for (const [label, spec] of parts) {
  const villain = expandToCombos(rangeFrom(spec), blockers)
  const r = equityVsRange(hero, villain, board)
  console.log(
    `${label.padEnd(32)} ${comboCount(villain).toFixed(0).padStart(3)} combos   T6s equity ${(r.equity * 100).toFixed(1)}%`,
  )
}
