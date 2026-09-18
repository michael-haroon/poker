/**
 * Per-seat variation on an archetype preset.
 *
 * Two stations at the same table should not be identical, or the app teaches
 * pattern matching against fixed numbers rather than reading people. But jitter
 * must not cross the boundaries the user is being trained to detect: if a
 * jittered "tight" player ends up at 45% VPIP, the ground truth label becomes a
 * lie and the type-identification score punishes a correct read.
 *
 * So jitter is applied freely and then the aggregate VPIP is pulled back inside
 * the archetype's band. The playbook's thresholds are the anchors: over about
 * 40% of hands is loose, under about 20% is tight.
 */

import { makeRng, type Rng } from '../engine/rng'
import type { PosGroup } from '../engine/positions'
import type { Bucket } from '../engine/board'
import { ARCHETYPE_PRESETS } from './archetypes'
import { cloneProfile, summariseProfile, type Archetype, type Profile } from './profile'

/** Allowed aggregate VPIP band per archetype, after jitter. */
export const VPIP_BANDS: Readonly<Record<Archetype, readonly [number, number]>> = {
  LP: [0.45, 0.68],
  MANIAC: [0.55, 0.78],
  LAG: [0.34, 0.48],
  TP: [0.11, 0.19],
  TAG: [0.19, 0.3],
}

const POS_GROUPS: readonly PosGroup[] = ['EP', 'MP', 'LP', 'SB', 'BB']

/** Multiplicative jitter around 1, clamped to +/- `spread`. */
function jitterMult(rng: Rng, spread: number): number {
  const u = rng.next() * 2 - 1
  return 1 + u * spread
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))

export interface JitterOptions {
  /** Fractional spread on most parameters. Default 0.15. */
  spread?: number
  /** Name to display. */
  name?: string
  id?: string
}

/**
 * Build a concrete profile from an archetype, with seeded per-seat variation.
 * Same seed gives the same opponent, which is what makes a session reproducible.
 */
export function makeProfile(archetype: Archetype, seed: number, opts: JitterOptions = {}): Profile {
  const spread = opts.spread ?? 0.15
  const rng = makeRng(seed)
  const base = ARCHETYPE_PRESETS[archetype]
  const p: Profile = cloneProfile({
    ...base,
    id: opts.id ?? `${archetype.toLowerCase()}-${seed}`,
    name: opts.name ?? archetype,
    avatarSeed: seed,
  } as Profile)

  // Preflop: each position group jitters independently, so one station is looser
  // from the blinds and another is looser on the button.
  for (const g of POS_GROUPS) {
    p.preflop.vpip[g] = clamp01(p.preflop.vpip[g] * jitterMult(rng, spread))
    p.preflop.pfr[g] = clamp01(p.preflop.pfr[g] * jitterMult(rng, spread))
    // A raise-first frequency above the entry frequency is incoherent.
    if (p.preflop.pfr[g] > p.preflop.vpip[g]) p.preflop.pfr[g] = p.preflop.vpip[g]
  }

  const scalars: (keyof typeof p.preflop)[] = [
    'limpBehind', 'isoRaise', 'coldCall', 'threeBet', 'threeBetBluff', 'foldTo3Bet',
    'callTo3Bet', 'fourBet', 'squeeze', 'priceSensitivity', 'positionalAwareness', 'edgeSoftness',
  ]
  for (const k of scalars) {
    const v = p.preflop[k]
    if (typeof v === 'number') {
      ;(p.preflop as unknown as Record<string, number>)[k as string] = clamp01(v * jitterMult(rng, spread))
    }
  }

  for (const st of ['flop', 'turn', 'river'] as const) {
    const s = p.postflop[st]
    const streetScalars: (keyof typeof s)[] = [
      'cbet', 'barrel', 'donk', 'raiseVsBet', 'checkRaise', 'betSizeSensitivity',
      'bluffFreq', 'slowplay', 'callDownFactor', 'sizeTell',
    ]
    for (const k of streetScalars) {
      const v = s[k]
      if (typeof v === 'number') {
        ;(s as unknown as Record<string, number>)[k as string] = clamp01(v * jitterMult(rng, spread))
      }
    }
    // Fold and bet tables jitter as a whole, preserving their shape: a player is
    // globally sticky or globally foldy, not sticky against one bucket only.
    const foldMult = jitterMult(rng, spread)
    const betMult = jitterMult(rng, spread)
    for (const b of Object.keys(s.foldToBet) as Bucket[]) {
      s.foldToBet[b] = clamp01(s.foldToBet[b] * foldMult)
      s.betWhenCheckedTo[b] = clamp01(s.betWhenCheckedTo[b] * betMult)
    }
  }

  p.gears.tiltProneness = clamp01(p.gears.tiltProneness * jitterMult(rng, spread))
  p.gears.tightenProneness = clamp01(p.gears.tightenProneness * jitterMult(rng, spread))
  p.showdown.wtsd = clamp01(p.showdown.wtsd * jitterMult(rng, spread))

  // Stack depth varies a lot in live games, and short stacking is itself a read.
  p.buyInBb = Math.round(p.buyInBb * jitterMult(rng, 0.3))

  return enforceVpipBand(p)
}

/**
 * Pull aggregate VPIP back inside the archetype's band by scaling every position
 * group uniformly, so the positional shape survives.
 */
export function enforceVpipBand(p: Profile): Profile {
  const [lo, hi] = VPIP_BANDS[p.archetype]
  const current = summariseProfile(p).vpip
  if (current >= lo && current <= hi) return p
  const target = current < lo ? lo : hi
  const factor = target / current
  for (const g of POS_GROUPS) {
    p.preflop.vpip[g] = clamp01(p.preflop.vpip[g] * factor)
    if (p.preflop.pfr[g] > p.preflop.vpip[g]) p.preflop.pfr[g] = p.preflop.vpip[g]
  }
  return p
}

/** A full table of opponents: an archetype mix with distinct seeds and names. */
export interface LineupSpec {
  archetype: Archetype
  count: number
}

const NAME_POOL = [
  'Sal', 'Dee', 'Rocco', 'Marge', 'Vinny', 'Ida', 'Chuck', 'Rosa', 'Hank', 'Bibi',
  'Duke', 'Nadia', 'Pete', 'Coco', 'Moe', 'Lupe', 'Gus', 'Wanda', 'Ray', 'Fran',
]

export function makeLineup(specs: readonly LineupSpec[], seed: number): Profile[] {
  const rng = makeRng(seed)
  const names = [...NAME_POOL]
  rng.shuffle(names)
  const out: Profile[] = []
  let i = 0
  for (const spec of specs) {
    for (let k = 0; k < spec.count; k++) {
      out.push(
        makeProfile(spec.archetype, seed * 1013 + i * 7919 + 17, {
          name: names[i % names.length]!,
          id: `bot-${i}`,
        }),
      )
      i++
    }
  }
  return out
}

/** The default live $1/$2 nine-handed table implied by the session review. */
export const DEFAULT_LINEUP: readonly LineupSpec[] = [
  { archetype: 'LP', count: 3 },
  { archetype: 'MANIAC', count: 1 },
  { archetype: 'LAG', count: 1 },
  { archetype: 'TP', count: 2 },
  { archetype: 'TAG', count: 1 },
]
