import { describe, it, expect } from 'vitest'
import { parseCards, type Card } from '../engine/cards'
import { evaluate } from '../engine/evaluator'
import { equityVsRange } from '../engine/equity'
import { blockersFrom, expandToCombos, rangeFrom, type RangeWeights } from '../engine/range'
import { topPercent } from '../engine/ranking'
import { canonicalCombo } from '../engine/hand-classes'
import { POSITION_OPENS } from '../engine/preset-ranges'
import {
  CLOSE,
  DRAW_KINDS,
  callEv,
  drawMath,
  drawerCards,
  gradeBet,
  gradeCall,
  impliedOddsNeeded,
  judgeBet,
  judgeCall,
  madeCards,
  makePostflopSpot,
  makePreflopSpot,
  maxCallableBet,
  minBetToDeny,
  nextSpot,
  realisationFor,
  shapeOf,
  CLOSE_PREFLOP_RAISE,
  SET_ON_FLOP,
  type PostflopSpot,
  type PreflopSpot,
  type Side,
} from './odds'

const two = (s: string) => parseCards(s) as [Card, Card]

/** A hand-built spot. `made` and `draw` are the two hands; side decides which is hero's. */
function spot(opts: {
  made: string
  draw: string
  board: string
  side: Side
  pot: number
  stack: number
  facing?: number
}): PostflopSpot {
  const made = two(opts.made)
  const draw = two(opts.draw)
  const board = parseCards(opts.board)
  return {
    type: 'postflop',
    seed: 0,
    side: opts.side,
    street: board.length === 3 ? 'flop' : 'turn',
    draw: 'flush',
    drawLabel: '',
    madeLabel: '',
    hero: opts.side === 'bet' ? made : draw,
    villain: opts.side === 'bet' ? draw : made,
    board,
    turnNote: null,
    pot: opts.pot,
    stack: opts.stack,
    facing: opts.facing ?? 0,
    math: drawMath(draw, made, board),
  }
}

describe('drawMath counts outs exactly', () => {
  it('a clean flush draw on the turn has 9 outs in 44 cards', () => {
    const m = drawMath(two('7h2h'), two('AsKd'), parseCards('Kh3cAhTs'))
    expect(m.outs.length).toBe(9)
    expect(m.unseen).toBe(44)
    expect(m.eqOne).toBeCloseTo(9 / 44, 10)
    expect(m.eqTwo).toBe(m.eqOne)
  })

  it('an open-ender on the flop is 8 of 45 for one card, about a third for two', () => {
    const m = drawMath(two('6h4c'), two('KdKh'), parseCards('Ts7c5d'))
    expect(m.outs.length).toBe(8)
    expect(m.eqOne).toBeCloseTo(8 / 45, 10)
    // 1 - (37/45)(36/44) = 32.7% from the outs alone, plus a little runner-runner.
    expect(m.eqTwo).toBeGreaterThan(0.327)
    expect(m.eqTwo).toBeLessThan(0.36)
  })

  it('a set against a made straight has 7 outs on the flop and 10 on the turn', () => {
    expect(drawMath(two('7c7s'), two('6h5d'), parseCards('8c7h4d')).outs.length).toBe(7)
    expect(drawMath(two('7c7s'), two('6h5d'), parseCards('8c7h4dQs')).outs.length).toBe(10)
  })

  it('a flush card that pairs the board is not an out against a set', () => {
    // Nine hearts are left, but the 2h and 9h pair the board and give the set of
    // kings a full house. Seven clean outs, not nine.
    const m = drawMath(two('AhQh'), two('KcKs'), parseCards('Kh7h2c9s'))
    expect(m.outs.length).toBe(7)
  })
})

describe('the price', () => {
  it('maxCallableBet solves equity = bet / (pot + 2 bet)', () => {
    const e = 0.2
    const b = maxCallableBet(e, 100)
    expect(b / (100 + 2 * b)).toBeCloseTo(e, 10)
    expect(maxCallableBet(0.5, 100)).toBe(Infinity)
  })

  it('implied odds needed is exactly what makes the call break even', () => {
    const e = 9 / 44
    const x = impliedOddsNeeded(e, 150, 50)
    expect(callEv(e, 150, 50)).toBeLessThan(0)
    expect(e * (150 + x) - (1 - e) * 50).toBeCloseTo(0, 8)
    expect(impliedOddsNeeded(0.4, 150, 50)).toBe(0)
  })
})

describe('betting against a draw', () => {
  // Turn, flush draw, $100 pot: they can call up to about $34.
  const s = spot({ made: 'AsKd', draw: '7h2h', board: 'Kh3cAhTs', side: 'bet', pot: 100, stack: 500 })

  it('finds the smallest bet that makes the call a mistake', () => {
    expect(minBetToDeny(s)).toBe(35)
  })

  it('grades a check, a small bet, the threshold and a big bet', () => {
    expect(judgeBet(s, 0).result).toBe('short')
    expect(judgeBet(s, 25).result).toBe('short')
    expect(judgeBet(s, 35).result).toBe('close')
    expect(judgeBet(s, 50).result).toBe('enough')
    expect(judgeBet(s, 25).callerEv).toBeGreaterThan(0)
    expect(judgeBet(s, 50).callerEv).toBeLessThan(0)
  })

  it('a flop bet that is all in prices two cards, so more can be worse', () => {
    // $25 pot, $25 behind. Any bet below all in buys one card (20%): $9 does it.
    // All in, they see the turn and the river (37.5%) and calling $25 to win $50
    // needs only 33%, so the shove under-charges them.
    const f = spot({ made: 'AhJc', draw: '8d2d', board: 'TdAcQd', side: 'bet', pot: 25, stack: 25 })
    expect(f.math.eqOne).toBeCloseTo(0.2, 10)
    expect(minBetToDeny(f)).toBe(9)
    expect(judgeBet(f, 12).result).toBe('enough')
    const shove = judgeBet(f, 25)
    expect(shove.allIn).toBe(true)
    expect(shove.cards).toBe(2)
    expect(shove.result).toBe('short')
  })

  it('a combo draw all in on the flop cannot be priced out', () => {
    // 15 outs, one card is a third; with only $40 behind, any bet that would price
    // one card is all in, and to the river they are the favourite.
    const c = spot({ made: 'KsTs', draw: '9h8h', board: 'Th7h2c', side: 'bet', pot: 50, stack: 40 })
    expect(c.math.outs.length).toBe(15)
    expect(c.math.eqTwo).toBeGreaterThan(0.5)
    expect(minBetToDeny(c)).toBeNull()
    expect(judgeBet(c, 40).result).toBe('cannot')
    expect(gradeBet(judgeBet(c, 40))).toBe('close')
    expect(gradeBet(judgeBet(c, 0))).toBe('wrong')
  })
})

describe('calling with a draw', () => {
  it('turn flush draw: call a quarter pot, fold a pot-size bet', () => {
    const small = spot({ made: 'AsKd', draw: '7h2h', board: 'Kh3cAhTs', side: 'call', pot: 100, stack: 500, facing: 25 })
    const big = { ...small, facing: 100 }
    expect(judgeCall(small).best).toBe('call')
    expect(judgeCall(big).best).toBe('fold')
    expect(gradeCall(judgeCall(small), 'call')).toBe('right')
    expect(gradeCall(judgeCall(big), 'call')).toBe('wrong')
  })

  it('a flop shove gives the caller two cards', () => {
    const s = spot({ made: 'AhJc', draw: '8d2d', board: 'TdAcQd', side: 'call', pot: 25, stack: 25, facing: 25 })
    const v = judgeCall(s)
    expect(v.cards).toBe(2)
    expect(v.best).toBe('call')
  })

  it('borderline prices accept either answer', () => {
    const s = spot({ made: 'AsKd', draw: '7h2h', board: 'Kh3cAhTs', side: 'call', pot: 100, stack: 500, facing: 35 })
    const v = judgeCall(s)
    expect(Math.abs(v.equity - v.required)).toBeLessThan(CLOSE)
    expect(v.best).toBe('either')
    expect(gradeCall(v, 'fold')).toBe('close')
  })
})

describe('generated spots are what they say they are', () => {
  for (const draw of DRAW_KINDS) {
    for (const street of ['flop', 'turn'] as const) {
      for (const side of ['bet', 'call'] as const) {
        it(`${draw} on the ${street}, ${side}ting`, () => {
          for (let seed = 1; seed <= 40; seed++) {
            const s = makePostflopSpot(seed * 7919, side, street, draw)
            const all = [...s.hero, ...s.villain, ...s.board]
            expect(new Set(all).size).toBe(all.length)
            expect(s.board.length).toBe(street === 'flop' ? 3 : 4)
            // The made hand is ahead now, and the draw has outs.
            expect(evaluate([...madeCards(s), ...s.board])).toBeGreaterThan(evaluate([...drawerCards(s), ...s.board]))
            expect(s.math.outs.length).toBeGreaterThan(0)
            if (side === 'call') {
              expect(s.facing).toBeGreaterThan(0)
              expect(s.facing).toBeLessThanOrEqual(s.stack)
            } else {
              expect(s.facing).toBe(0)
            }
          }
        })
      }
    }
  }

  it('generation is reproducible from the seed', () => {
    expect(makePostflopSpot(42, 'bet', 'turn', 'combo')).toEqual(makePostflopSpot(42, 'bet', 'turn', 'combo'))
  })

  it('preflop spots account for the money that is already in', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const p = makePreflopSpot(seed, 'allIn')
      expect(p.allIn).toBe(true)
      expect(p.behind).toBe(0)
      expect(p.toCall).toBeGreaterThan(0)
      expect(p.toCall).toBeLessThan(p.pot)
      expect(p.equity).toBeGreaterThan(0.1)
      expect(p.equity).toBeLessThan(0.9)
      expect(p.hero[0]).not.toBe(p.hero[1])
    }
  })

  it('nextSpot respects the filters and never deals a preflop bet', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = nextSpot(seed, { sides: ['bet'], streets: ['preflop', 'turn'], draws: ['gutshot'] })
      expect(s.type).toBe('postflop')
      expect(s.side).toBe('bet')
      expect(s.street).toBe('turn')
      expect(s.draw).toBe('gutshot')
    }
  })
})

describe('preflop calls with stacks behind', () => {
  it('classifies hand shapes', () => {
    expect(shapeOf(...two('7c7d'))).toBe('pair')
    expect(shapeOf(...two('8h7h'))).toBe('suited')
    expect(shapeOf(...two('As9d'))).toBe('offHigh')
    expect(shapeOf(...two('KsTd'))).toBe('offHigh')
    expect(shapeOf(...two('Ks4d'))).toBe('offLow')
    expect(shapeOf(...two('8s7d'))).toBe('offLow')
  })

  it('realises less out of position, and least with weak offsuit hands', () => {
    expect(realisationFor('offLow', false)).toBeLessThan(realisationFor('offHigh', false))
    expect(realisationFor('offHigh', false)).toBeLessThan(realisationFor('suited', false))
    for (const shape of ['pair', 'suited', 'offHigh', 'offLow'] as const) {
      expect(realisationFor(shape, false)).toBeLessThan(realisationFor(shape, true))
    }
  })

  it('flops a set about one time in eight and a half', () => {
    expect(SET_ON_FLOP).toBeCloseTo(0.1176, 4)
  })

  it('generates raised spots that leave money behind and are priced correctly', () => {
    const kinds = new Set<string>()
    for (let seed = 1; seed <= 24; seed++) {
      const p = makePreflopSpot(seed * 101, 'raise')
      kinds.add(p.kind)
      expect(p.allIn).toBe(false)
      expect(p.behind).toBeGreaterThan(0)
      expect(p.toCall).toBeGreaterThan(0)
      expect(p.toCall).toBeLessThan(p.pot)
      expect(p.shape).toBe(shapeOf(p.hero[0], p.hero[1]))
      const v = judgeCall(p)
      expect(v.close).toBe(CLOSE_PREFLOP_RAISE)
      expect(v.realisation).toBe(realisationFor(p.shape, p.inPosition))
      expect(v.equity).toBeCloseTo(Math.min(1, p.equity * v.realisation), 10)
    }
    expect(kinds).toEqual(new Set(['defend', 'threeBet', 'coldCall']))
  })

  it('big blind against a button open: blinds and the open are in the pot', () => {
    // Find a defend spot against the button and check the money directly.
    for (let seed = 1; seed < 400; seed++) {
      const p = makePreflopSpot(seed, 'raise')
      if (p.kind !== 'defend' || !p.story.includes('button')) continue
      const open = Number(/raises to \$(\d+)/.exec(p.story)![1])
      expect(p.pot).toBe(open + 2 + 1)
      expect(p.toCall).toBe(open - 2)
      expect(p.inPosition).toBe(false)
      return
    }
    throw new Error('no button defend spot generated')
  })

  it('turning the adjustment off judges raw equity', () => {
    const p = makePreflopSpot(7, 'raise')
    const v = judgeCall(p, { realise: false })
    expect(v.realisation).toBe(1)
    expect(v.equity).toBe(p.equity)
  })

  it('all-in spots are never adjusted', () => {
    const p = makePreflopSpot(7, 'allIn')
    const v = judgeCall(p)
    expect(v.realisation).toBe(1)
    expect(v.close).toBe(CLOSE)
  })

  it('nextSpot deals raised spots from the preflopRaise filter', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const s = nextSpot(seed, { sides: ['call'], streets: ['preflopRaise'], draws: [] })
      expect(s.type).toBe('preflop')
      if (s.type === 'preflop') expect(s.allIn).toBe(false)
    }
  })
})

describe('the realisation table gets the undisputed preflop decisions right', () => {
  /** A raised preflop spot built by hand: hero's class against a range at a price. */
  function raised(hand: string, range: RangeWeights, pot: number, toCall: number, inPosition: boolean): PreflopSpot {
    const hero = canonicalCombo(hand)
    const equity = equityVsRange(hero, expandToCombos(range, blockersFrom(hero)), [], { trials: 40_000, seed: 3 }).equity
    return {
      type: 'preflop', seed: 0, side: 'call', street: 'preflop', draw: null, kind: 'defend', allIn: false,
      hero, heroClass: hand, shape: shapeOf(hero[0], hero[1]), villainRange: range, rangeLabel: '', rangeSpec: null,
      story: '', pot, toCall, behind: 190, inPosition, bb: 2, equity,
    }
  }
  const btn = rangeFrom(POSITION_OPENS.BTN!.spec)
  const utg = rangeFrom(POSITION_OPENS.UTG!.spec)

  // Big blind against a $5 button open: $8 in the middle, $3 to call.
  it.each(['T8o', 'K4o', 'Q6o', '85s', 'A2o'])('defends %s against a button min-raise', (h) => {
    expect(judgeCall(raised(h, btn, 8, 3, false)).best).not.toBe('fold')
  })
  it.each(['72o', '83o'])('folds %s against a button min-raise', (h) => {
    expect(judgeCall(raised(h, btn, 8, 3, false)).best).toBe('fold')
  })

  // Big blind against a $6 under-the-gun open: $9 in the middle, $4 to call.
  it.each(['22', '65s', 'QTs'])('defends %s against an under-the-gun open', (h) => {
    expect(judgeCall(raised(h, utg, 9, 4, false)).best).not.toBe('fold')
  })
  it.each(['K4o', 'Q8o', 'A5o'])('folds %s against an under-the-gun open', (h) => {
    expect(judgeCall(raised(h, utg, 9, 4, false)).best).toBe('fold')
  })

  // Cutoff flatting a $6 under-the-gun open: $9 in the middle, $6 to call.
  it('flats 99 but not KJo or ATo behind an under-the-gun open', () => {
    expect(judgeCall(raised('99', utg, 9, 6, true)).best).toBe('call')
    expect(judgeCall(raised('KJo', utg, 9, 6, true)).best).toBe('fold')
    expect(judgeCall(raised('ATo', utg, 9, 6, true)).best).toBe('fold')
  })

  // Button opened to $6, big blind 3-bets to $24: $33 in the middle, $18 to call.
  it('calls a 3-bet in position with KQs and 99', () => {
    expect(judgeCall(raised('KQs', topPercent(8), 33, 18, true)).best).toBe('call')
    expect(judgeCall(raised('99', topPercent(8), 33, 18, true)).best).toBe('call')
  })
})
