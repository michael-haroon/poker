import { describe, it, expect } from 'vitest'
import { coachingFor, gearLabel, type CoachingInput } from './coaching'
import type { Archetype } from '../bots/profile'
import type { Action } from '../engine/state/types'

const base = (over: Partial<CoachingInput> = {}): CoachingInput => ({
  archetype: 'LP',
  mode: 'steady',
  grade: 'mistake',
  villainName: 'Sal',
  chosen: { type: 'check' },
  best: { type: 'bet', to: 40 },
  street: 'river',
  villainWasAggressive: false,
  equity: 0.7,
  ...over,
})

const headline = (over: Partial<CoachingInput>) => coachingFor(base(over))?.headline ?? null

describe('coaching follows the playbook, one adjustment at a time', () => {
  it('tells you to bet when you checked against someone who cannot fold', () => {
    for (const a of ['LP', 'MANIAC'] as Archetype[]) {
      expect(headline({ archetype: a })).toMatch(/Bet\./)
    }
  })

  it('tells you not to bluff a station', () => {
    // Folding was better, and also the commoner case where checking was better.
    for (const best of [{ type: 'fold' } as const, { type: 'check' } as const]) {
      expect(
        headline({ archetype: 'LP', chosen: { type: 'bet', to: 40 }, best, equity: 0.2 }),
      ).toMatch(/not bluff/)
    }
  })

  it('does not call a strong hand a bluff just because a different line was better', () => {
    expect(
      headline({
        archetype: 'LP',
        chosen: { type: 'bet', to: 40 },
        best: { type: 'check' },
        equity: 0.82,
      }) ?? '',
    ).not.toMatch(/not bluff/)
  })

  it('tells you to believe a passive player who raises', () => {
    for (const a of ['LP', 'TP'] as Archetype[]) {
      expect(
        headline({
          archetype: a,
          villainWasAggressive: true,
          chosen: { type: 'call' },
          best: { type: 'fold' },
        }),
      ).toMatch(/Believe/)
    }
  })

  it('tells you to call a maniac down lighter', () => {
    expect(
      headline({ archetype: 'MANIAC', chosen: { type: 'fold' }, best: { type: 'call' } }),
    ).toMatch(/lighter/)
  })

  it('tells you to fold more against the one type worth folding to', () => {
    for (const a of ['LAG', 'TAG'] as Archetype[]) {
      expect(
        headline({ archetype: a, chosen: { type: 'call' }, best: { type: 'fold' } }),
      ).toMatch(/Fold more/)
    }
  })

  it('tells you to bet bigger when the size was the error', () => {
    expect(
      headline({
        archetype: 'LP',
        chosen: { type: 'bet', to: 20 },
        best: { type: 'bet', to: 60 },
      }),
    ).toMatch(/bigger/)
  })

  it('tells you to bet at a rock more often', () => {
    expect(headline({ archetype: 'TP', chosen: { type: 'check' }, best: { type: 'bet', to: 30 } })).toMatch(
      /more often/,
    )
  })
})

describe('a gear change outranks the type', () => {
  it('reads tilt first, whatever the underlying type', () => {
    for (const a of ['LP', 'TP', 'TAG', 'LAG', 'MANIAC'] as Archetype[]) {
      const c = coachingFor(base({ archetype: a, mode: 'tilted' }))
      expect(c?.headline, a).toMatch(/on tilt/)
    }
  })

  it('reads a tightened opponent when you called or checked', () => {
    expect(
      headline({ archetype: 'LP', mode: 'tightened', chosen: { type: 'call' }, best: { type: 'fold' } }),
    ).toMatch(/tightened up/)
  })

  it('does not cry tilt when the play was already right', () => {
    for (const grade of ['best', 'fine'] as const) {
      const c = coachingFor(base({ mode: 'tilted', grade, chosen: { type: 'bet', to: 40 }, best: { type: 'bet', to: 40 } }))
      expect(c?.headline ?? '').not.toMatch(/on tilt/)
    }
  })
})

describe('coaching stays quiet when it has nothing to add', () => {
  it('says nothing when the chosen action was the best one', () => {
    const same: Action = { type: 'bet', to: 40 }
    expect(coachingFor(base({ grade: 'best', chosen: same, best: same }))).toBeNull()
  })

  it('says nothing when hero has not acted', () => {
    expect(coachingFor(base({ chosen: null, grade: 'best' }))).toBeNull()
  })

  it('never returns an empty message', () => {
    const archetypes: Archetype[] = ['LP', 'MANIAC', 'LAG', 'TP', 'TAG']
    const actions: Action[] = [
      { type: 'fold' },
      { type: 'check' },
      { type: 'call' },
      { type: 'bet', to: 25 },
      { type: 'raise', to: 80 },
    ]
    for (const archetype of archetypes) {
      for (const chosen of actions) {
        for (const best of actions) {
          for (const villainWasAggressive of [true, false]) {
            const c = coachingFor(base({ archetype, chosen, best, villainWasAggressive }))
            if (!c) continue
            expect(c.headline.length).toBeGreaterThan(8)
            expect(c.detail.length).toBeGreaterThan(20)
            // It must name the opponent or speak in the second person, never both blank.
            expect(/Sal|you|your|They|Their/i.test(c.headline + c.detail)).toBe(true)
          }
        }
      }
    }
  })
})

describe('gear labels', () => {
  it('says nothing for a player in their normal gear', () => {
    expect(gearLabel('steady')).toBeNull()
  })
  it('names the others', () => {
    expect(gearLabel('tilted')).toBe('Tilted')
    expect(gearLabel('tightened')).toBe('Tightened up')
  })
})
