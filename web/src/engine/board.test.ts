import { describe, it, expect } from 'vitest'
import { parseCards, parseCard } from './cards'
import { analyseBoard, bucketOf, pairKindOf, hasDraw, DrawFlag, clearBoardCache, BUCKETS } from './board'
import { comboIndex } from './hand-classes'
import { blockersFrom } from './range'

const combo = (s: string) => {
  const [a, b] = parseCards(s)
  return comboIndex(a!, b!)
}

describe('board analysis: buckets', () => {
  const board = parseCards('Kh7d2c') // the playbook's K-7-2 rainbow example
  const a = analyseBoard(board)

  it('an overpair is an overpair', () => {
    expect(bucketOf(a, combo('AsAh'))).toBe('overpair')
    expect(pairKindOf(a, combo('AsAh'))).toBe('overpair')
  })
  it('top pair is top pair', () => {
    expect(bucketOf(a, combo('KsQh'))).toBe('topPair')
    expect(pairKindOf(a, combo('KsQh'))).toBe('top')
  })
  it('middle pair is middle pair', () => {
    expect(bucketOf(a, combo('7s8h'))).toBe('midPair')
  })
  it('bottom pair is a weak pair', () => {
    expect(bucketOf(a, combo('2s8h'))).toBe('weakPair')
    expect(pairKindOf(a, combo('2s8h'))).toBe('bottom')
  })
  it('a pocket pair below the whole board is an underpair', () => {
    expect(pairKindOf(analyseBoard(parseCards('Kh7d5c')), combo('3s3h'))).toBe('under')
    expect(pairKindOf(a, combo('5s5h'))).toBe('middle')
  })
  it('a set is the nuts on this board', () => {
    expect(bucketOf(a, combo('7s7h'))).toBe('nuts')
  })
  it('two pair is twoPairPlus or better', () => {
    expect(['twoPairPlus', 'nuts']).toContain(bucketOf(a, combo('Ks7h')))
  })
  it('T6s with no draw is air on a rainbow K72', () => {
    expect(bucketOf(a, combo('Ts6h'))).toBe('air')
  })
  it('T6s beats nothing in the playbook check-raise example', () => {
    // Section 5: T6s "beats zero of" the tight-passive check-raising range.
    expect(a.strength[combo('Ts6h')]!).toBeLessThan(0.35)
  })
})

describe('board analysis: draws', () => {
  it('detects a flush draw', () => {
    const a = analyseBoard(parseCards('Kh7h2c'))
    expect(hasDraw(a, combo('AhQh'), DrawFlag.FlushDraw)).toBe(true)
    expect(bucketOf(a, combo('AhQh'))).toBe('strongDraw')
  })
  it('detects an open-ended straight draw', () => {
    const a = analyseBoard(parseCards('9h8d2c'))
    expect(hasDraw(a, combo('TsJh'), DrawFlag.OESD)).toBe(true)
    expect(bucketOf(a, combo('TsJh'))).toBe('strongDraw')
  })
  it('detects a gutshot', () => {
    const a = analyseBoard(parseCards('9h8d2c'))
    expect(hasDraw(a, combo('QsJh'), DrawFlag.Gutshot)).toBe(true)
    expect(bucketOf(a, combo('QsJh'))).toBe('weakDraw')
  })
  it('detects a backdoor flush draw on the flop only', () => {
    const flop = analyseBoard(parseCards('Kh7d2c'))
    expect(hasDraw(flop, combo('AhQh'), DrawFlag.BackdoorFlush)).toBe(true)
    const turn = analyseBoard(parseCards('Kh7d2c9s'))
    expect(hasDraw(turn, combo('AhQh'), DrawFlag.BackdoorFlush)).toBe(false)
  })
  it('finds no draws on the river', () => {
    const a = analyseBoard(parseCards('Kh7h2c9s4d'))
    for (let ci = 0; ci < 1326; ci++) {
      if (a.blocked[ci]) continue
      expect(a.draws[ci]! & (DrawFlag.FlushDraw | DrawFlag.OESD | DrawFlag.Gutshot)).toBe(0)
    }
  })
  it('counts overcards', () => {
    const a = analyseBoard(parseCards('9h7d2c'))
    expect(hasDraw(a, combo('AsKh'), DrawFlag.TwoOvercards)).toBe(true)
    expect(hasDraw(a, combo('As5h'), DrawFlag.OneOvercard)).toBe(true)
  })
})

describe('board analysis: strength percentiles', () => {
  it('ranks the nuts at the top and air at the bottom', () => {
    const a = analyseBoard(parseCards('Kh7d2c'))
    expect(a.strength[combo('KsKd')]!).toBeGreaterThan(0.99)
    expect(a.strength[combo('4s3h')]!).toBeLessThan(0.2)
  })
  it('is monotone with the evaluator score', () => {
    const a = analyseBoard(parseCards('Th8d3c'))
    const pairs: [number, number][] = []
    for (let ci = 0; ci < 1326; ci++) if (!a.blocked[ci]) pairs.push([a.scores[ci]!, a.strength[ci]!])
    pairs.sort((x, y) => x[0] - y[0])
    for (let i = 1; i < pairs.length; i++) {
      expect(pairs[i]![1]).toBeGreaterThanOrEqual(pairs[i - 1]![1] - 1e-6)
    }
  })
  it('excludes board cards and blockers from the available set', () => {
    clearBoardCache()
    const plain = analyseBoard(parseCards('Kh7d2c'))
    // 1326 combos minus those using any of 3 board cards: C(49,2) = 1176
    expect(plain.available).toBe(1176)
    const withHero = analyseBoard(parseCards('Kh7d2c'), blockersFrom(parseCards('AsAd')))
    expect(withHero.available).toBe(1081) // C(47,2)
    expect(withHero.blocked[combo('AsAd')]).toBe(1)
  })
})

describe('board texture', () => {
  it('classifies a dry rainbow board', () => {
    const t = analyseBoard(parseCards('Kh7d2c')).texture
    expect(t.rainbow).toBe(true)
    expect(t.paired).toBe(false)
    expect(t.wetness).toBeLessThan(0.4)
  })
  it('classifies a monotone connected board as wet', () => {
    const t = analyseBoard(parseCards('9s8s7s')).texture
    expect(t.monotone).toBe(true)
    expect(t.connected).toBeGreaterThan(0.5)
    expect(t.wetness).toBeGreaterThan(0.7)
  })
  it('classifies a paired board', () => {
    const t = analyseBoard(parseCards('7h7d2c')).texture
    expect(t.paired).toBe(true)
    expect(t.trips).toBe(false)
  })
  it('reads the session review board 9s8h5s6sJs as wet', () => {
    const t = analyseBoard(parseCards('9s8h5s6sJs')).texture
    expect(t.wetness).toBeGreaterThan(0.6)
  })
})

describe('paired and trips boards: what the hand adds, not what the board gives', () => {
  // On A-A-8 every player holds a pair of aces. Calling that a made hand made bots
  // unfoldable on ~17% of flops, which in turn had the scorer recommending bets
  // twenty times the pot because nobody ever folded to them.
  it('a hand with no pair of its own is not a made pair', () => {
    const a = analyseBoard(parseCards('AdAs8d'))
    expect(bucketOf(a, combo('9c2h'))).toBe('air')
    expect(pairKindOf(a, combo('9c2h'))).toBe('none')
    expect(a.contributes[combo('9c2h')]).toBe(0)
  })

  it('a good kicker on a paired board plays like a weak made hand', () => {
    const a = analyseBoard(parseCards('AdAs8d'))
    expect(bucketOf(a, combo('Kc5h'))).toBe('weakPair')
  })

  it('trips on the board do not give everyone a monster', () => {
    const a = analyseBoard(parseCards('7h7d7s'))
    for (const hand of ['9c2h', '8c3h']) {
      expect(bucketOf(a, combo(hand)), hand).toBe('air')
    }
    // A pocket pair really does have a full house.
    expect(bucketOf(a, combo('5c5h'))).toBe('twoPairPlus')
  })

  it('still recognises the hands that do use their own cards', () => {
    const a = analyseBoard(parseCards('AdAs8d'))
    expect(bucketOf(a, combo('AcKh'))).toBe('nuts') // trip aces
    expect(bucketOf(a, combo('8c3h'))).toBe('twoPairPlus') // aces and eights
    const k = analyseBoard(parseCards('KhKd4c'))
    expect(bucketOf(k, combo('Kc5h'))).toBe('nuts') // trip kings
  })

  it('an unpaired board is unaffected', () => {
    const a = analyseBoard(parseCards('Kh7d2c'))
    expect(bucketOf(a, combo('KsQh'))).toBe('topPair')
    expect(bucketOf(a, combo('7s8h'))).toBe('midPair')
    expect(bucketOf(a, combo('2s8h'))).toBe('weakPair')
    expect(bucketOf(a, combo('AsAh'))).toBe('overpair')
    expect(bucketOf(a, combo('4s3h'))).toBe('air')
  })

  it('every combo on a paired board still gets exactly one bucket', () => {
    for (const board of ['AdAs8d', '7h7d7s', 'KhKd4c', '9s9h2c']) {
      const a = analyseBoard(parseCards(board))
      for (let ci = 0; ci < 1326; ci++) {
        if (a.blocked[ci]) continue
        expect(BUCKETS[a.bucket[ci]!], `${board} combo ${ci}`).toBeDefined()
      }
    }
  })
})
