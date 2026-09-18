/**
 * How often a deal yields a spot on each street, with hands played out properly.
 * Sets the retry budget the trainer needs for a street drill.
 */
import { Session } from '../src/game/session'
import { makeLineup, DEFAULT_LINEUP } from '../src/bots/jitter'
import { legalActions } from '../src/engine/state/hand'
import { check, fold, call, type TableConfig } from '../src/engine/state/types'

const CONFIG: TableConfig = { seats: 9, sb: 1, bb: 2, minBuyIn: 100, maxBuyIn: 600 }
const N = 3000

for (const street of ['flop', 'turn', 'river'] as const) {
  const s = new Session(
    { config: CONFIG, heroSeat: 0, heroBuyIn: 300, gearFrequency: 'off', seed: 17, watchFoldedHands: true },
    makeLineup(DEFAULT_LINEUP, 17),
  )
  let reached = 0
  for (let i = 0; i < N; i++) {
    const c = s.startHand()
    if (!c.fastForwardTo(street)) continue
    reached++
    // Play it out so the session can commit it, as the trainer does.
    while (!c.isComplete) {
      if (c.advance()) {
        const l = legalActions(c.state)
        c.heroAct(l.canCheck ? check() : l.callAmount <= 20 ? call() : fold())
      }
    }
    s.finishHand(c.toRecord())
  }
  const rate = reached / N
  const attemptsFor999 = Math.ceil(Math.log(0.001) / Math.log(1 - rate))
  console.log(
    `${street.padEnd(6)} ${(rate * 100).toFixed(1)}% of deals  ` +
      `(1 in ${(1 / rate).toFixed(0)}; ${attemptsFor999} retries gives a 99.9% chance of finding one)`,
  )
}
