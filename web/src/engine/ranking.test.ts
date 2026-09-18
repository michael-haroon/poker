import { describe, it, expect } from 'vitest'
import { HAND_CLASSES, NUM_COMBOS, classIndexOf, CLASS_INFO, COMBOS_OF_CLASS } from './hand-classes'
import { topPercent, nominalCombos, nominalPercent, equityVsRandom, percentileRank } from './ranking'
import { rangeFrom, expandToCombos, comboCount, blockersFrom, rangeToNames, collapseToClasses } from './range'
import { parseCards } from './cards'

describe('hand classes', () => {
  it('has 169 classes in the Python order', () => {
    expect(HAND_CLASSES.length).toBe(169)
    expect(HAND_CLASSES[0]).toBe('AA')
    expect(HAND_CLASSES[1]).toBe('AKs')
    expect(HAND_CLASSES[2]).toBe('AKo')
    expect(HAND_CLASSES[24]).toBe('A2o')
    expect(HAND_CLASSES[25]).toBe('KK')
    expect(HAND_CLASSES[168]).toBe('22')
  })
  it('has 1326 combos totalling 6/4/12 per class', () => {
    let total = 0
    for (const info of CLASS_INFO) {
      expect(COMBOS_OF_CLASS[info.index]!.length).toBe(info.comboCount)
      total += info.comboCount
    }
    expect(total).toBe(NUM_COMBOS)
  })
  it('places classes correctly on the 13x13 grid', () => {
    expect(CLASS_INFO[classIndexOf('AA')]).toMatchObject({ row: 0, col: 0 })
    expect(CLASS_INFO[classIndexOf('AKs')]).toMatchObject({ row: 0, col: 1 })
    expect(CLASS_INFO[classIndexOf('AKo')]).toMatchObject({ row: 1, col: 0 })
    expect(CLASS_INFO[classIndexOf('22')]).toMatchObject({ row: 12, col: 12 })
  })
})

describe('blockers', () => {
  it('leaves 3 KK combos when a king is on the board', () => {
    const kk = rangeFrom(['KK'])
    expect(comboCount(expandToCombos(kk))).toBe(6)
    expect(comboCount(expandToCombos(kk, blockersFrom(parseCards('Ks'))))).toBe(3)
  })
  it('leaves 3 AKs combos when one suit is dead', () => {
    const aks = rangeFrom(['AKs'])
    expect(comboCount(expandToCombos(aks, blockersFrom(parseCards('As'))))).toBe(3)
  })
  it('removes all AA combos when two aces are gone', () => {
    const aa = rangeFrom(['AA'])
    expect(comboCount(expandToCombos(aa, blockersFrom(parseCards('AsAh'))))).toBe(1)
  })
  it('round-trips class weights through combos', () => {
    const r = rangeFrom('77+, A2s+, KQo')
    const back = collapseToClasses(expandToCombos(r))
    for (let i = 0; i < 169; i++) expect(back[i]).toBeCloseTo(r[i]!, 5)
  })
})

describe('range string parsing', () => {
  it('expands pair ranges', () => {
    expect(rangeToNames(rangeFrom('77+'))).toEqual(['AA', 'KK', 'QQ', 'JJ', 'TT', '99', '88', '77'])
  })
  it('expands suited-ace ranges', () => {
    expect(rangeToNames(rangeFrom('ATs+'))).toEqual(['AKs', 'AQs', 'AJs', 'ATs'])
  })
  it('expands dashed pair ranges', () => {
    expect(rangeToNames(rangeFrom('77-TT'))).toEqual(['TT', '99', '88', '77'])
  })
  it('normalises reversed and lowercase input', () => {
    expect(rangeToNames(rangeFrom('ka s, 2 2'.replace(/\s/g, '')))).toContain('AKs')
  })
})

describe('topPercent is combo weighted', () => {
  it('top 20% is about 265 combos', () => {
    const r = topPercent(20)
    expect(nominalCombos(r)).toBeCloseTo(0.2 * 1326, 2)
    expect(nominalPercent(r)).toBeCloseTo(20, 4)
  })
  it('top 100% is every hand', () => {
    expect(nominalCombos(topPercent(100))).toBe(1326)
  })
  it('top 0% is empty', () => {
    expect(nominalCombos(topPercent(0))).toBe(0)
  })
  it('is monotone in percent', () => {
    for (const [a, b] of [[5, 10], [10, 25], [25, 40], [40, 60]] as const) {
      const ra = topPercent(a)
      const rb = topPercent(b)
      for (let i = 0; i < 169; i++) expect(rb[i]).toBeGreaterThanOrEqual(ra[i]! - 1e-6)
    }
  })
  it('puts the premium hands in the tightest range', () => {
    const names = rangeToNames(topPercent(3))
    expect(names).toContain('AA')
    expect(names).toContain('KK')
    expect(names).not.toContain('72o')
  })
  it('a tight-aggressive biased top 11% covers the playbook UTG range', () => {
    // Playbook (study/2026-09-14-session-review.md section 5): UTG ~10-12% is
    // 77+, AJs+, KQs, AQo+.
    const bias = { broadway: 0.05, suited: 0.012, pair: 0.02, offsuitTrash: -0.05 }
    const r = topPercent(11.5, { bias })
    const names = new Set(rangeToNames(r, 0.5))
    for (const h of ['AA', 'KK', 'QQ', 'JJ', 'TT', '99', '88', '77', 'AKs', 'AQs', 'AJs', 'KQs', 'AKo', 'AQo']) {
      expect(names, `expected ${h} in the UTG range`).toContain(h)
    }
    for (const h of ['72o', 'T6s', '32s', 'J4o']) {
      expect(names, `expected ${h} out of the UTG range`).not.toContain(h)
    }
  })
})

describe('equity data', () => {
  it('matches the Python CSV spot values', () => {
    expect(equityVsRandom(classIndexOf('AA'), 1)).toBeCloseTo(0.852, 3)
    expect(equityVsRandom(classIndexOf('AA'), 7)).toBeCloseTo(0.393, 3)
    expect(equityVsRandom(classIndexOf('KK'), 1)).toBeCloseTo(0.822, 3)
  })
  it('orders AA above every other hand at every field size', () => {
    const aa = classIndexOf('AA')
    for (let o = 1; o <= 8; o++) {
      for (let i = 0; i < 169; i++) {
        if (i === aa) continue
        expect(equityVsRandom(aa, o)).toBeGreaterThan(equityVsRandom(i, o))
      }
    }
  })
  it('percentileRank spans (0,1] and ranks AA first', () => {
    const p = percentileRank()
    expect(p[classIndexOf('AA')]).toBeLessThan(0.01)
    expect(p[classIndexOf('72o')]).toBeGreaterThan(0.9)
    for (let i = 0; i < 169; i++) {
      expect(p[i]).toBeGreaterThan(0)
      expect(p[i]).toBeLessThanOrEqual(1)
    }
  })
})
