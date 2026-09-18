/**
 * Exact preflop equity against a uniformly random hand, by full enumeration.
 *
 * Settles Monte Carlo disagreements: enumerates all C(48,5) = 1,712,304 boards
 * and, for each, all C(43,2) = 903 villain combos. About 1.55 billion
 * evaluations per hero hand.
 */
import { evaluate7 } from '../src/engine/evaluator'
import { canonicalCombo } from '../src/engine/hand-classes'
import { formatCards } from '../src/engine/cards'

function exactVsRandom(heroClass: string): number {
  const [h0, h1] = canonicalCombo(heroClass)
  const deck: number[] = []
  for (let c = 0; c < 52; c++) if (c !== h0 && c !== h1) deck.push(c)
  const n = deck.length // 50

  let acc = 0
  let count = 0

  for (let i = 0; i < n; i++) {
    const b0 = deck[i]!
    for (let j = i + 1; j < n; j++) {
      const b1 = deck[j]!
      for (let k = j + 1; k < n; k++) {
        const b2 = deck[k]!
        for (let l = k + 1; l < n; l++) {
          const b3 = deck[l]!
          for (let m = l + 1; m < n; m++) {
            const b4 = deck[m]!
            const heroScore = evaluate7(h0, h1, b0, b1, b2, b3, b4)
            // Villain combos from the cards not used by hero or the board.
            for (let p = 0; p < n; p++) {
              if (p === i || p === j || p === k || p === l || p === m) continue
              const v0 = deck[p]!
              for (let q = p + 1; q < n; q++) {
                if (q === i || q === j || q === k || q === l || q === m) continue
                const vs = evaluate7(v0, deck[q]!, b0, b1, b2, b3, b4)
                count++
                if (heroScore > vs) acc += 1
                else if (heroScore === vs) acc += 0.5
              }
            }
          }
        }
      }
    }
  }
  console.log(`  enumerated ${count.toLocaleString()} (board, villain) pairs`)
  return acc / count
}

const hands = process.argv.slice(2)
if (hands.length === 0) hands.push('87s')
for (const h of hands) {
  const t0 = performance.now()
  const e = exactVsRandom(h)
  console.log(
    `${h} (${formatCards(canonicalCombo(h))}) vs a random hand = ${(e * 100).toFixed(4)}%  [${((performance.now() - t0) / 1000).toFixed(0)}s]`,
  )
}
