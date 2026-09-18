/** Evaluator throughput benchmark. Asserts >= 2M evals/sec. */
import { evaluate7 } from '../src/engine/evaluator'
import { makeRng } from '../src/engine/rng'

const rng = makeRng(42)
const deck = new Uint8Array(52)
for (let i = 0; i < 52; i++) deck[i] = i

// Pre-generate hands so we measure the evaluator, not the shuffler.
const N = 2_000_000
const hands = new Uint8Array(N * 7)
for (let n = 0; n < N; n++) {
  for (let i = 51; i > 44; i--) {
    const j = rng.int(i + 1)
    const t = deck[i]!
    deck[i] = deck[j]!
    deck[j] = t
  }
  for (let k = 0; k < 7; k++) hands[n * 7 + k] = deck[45 + k]!
}

// Warm up the JIT.
let sink = 0
for (let n = 0; n < 200_000; n++) {
  const o = n * 7
  sink ^= evaluate7(hands[o]!, hands[o + 1]!, hands[o + 2]!, hands[o + 3]!, hands[o + 4]!, hands[o + 5]!, hands[o + 6]!)
}

const t0 = performance.now()
for (let n = 0; n < N; n++) {
  const o = n * 7
  sink ^= evaluate7(hands[o]!, hands[o + 1]!, hands[o + 2]!, hands[o + 3]!, hands[o + 4]!, hands[o + 5]!, hands[o + 6]!)
}
const ms = performance.now() - t0
const perSec = (N / ms) * 1000

console.log(`${N.toLocaleString()} evaluations in ${ms.toFixed(0)} ms`)
console.log(`${(perSec / 1e6).toFixed(2)}M evals/sec  (sink ${sink})`)
if (perSec < 2e6) {
  console.error('FAIL: below the 2M evals/sec floor')
  process.exit(1)
}
console.log('PASS')
