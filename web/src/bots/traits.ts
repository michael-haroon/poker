/**
 * Traits: named tells layered on top of an archetype.
 *
 * An archetype says how loose and how aggressive someone is. A trait says the
 * specific thing you notice after an orbit or two: "only bets when they hit",
 * "a raise means a monster", "bets every time it is checked to them". Each trait
 * is a pure transform of profile parameters, so it acts only through
 * actionDistribution. That is the one rule that keeps the range tracker exact:
 * a tendency expressed anywhere else would make the "true range" fiction.
 *
 * Traits are applied after jitter and before gear modes, so a trapper who tilts
 * is still a trapper, just a wilder one.
 */

import type { Rng } from '../engine/rng'
import {
  cloneProfile,
  POSTFLOP_STREETS,
  type Archetype,
  type PostflopStreetParams,
  type Profile,
  type StreetPF,
} from './profile'

export type TraitId =
  | 'fitOrFold'
  | 'raisesNearNuts'
  | 'stabber'
  | 'trapper'
  | 'station'
  | 'sizeTell'
  | 'givesUpTurn'
  | 'donker'

export interface Trait {
  id: TraitId
  label: string
  /** What you would write in your notes. Shown in scouted mode. */
  tell: string
  /** What it means for their range, for the replay. */
  meaning: string
  /** Traits that contradict this one and are never dealt together. */
  conflictsWith: readonly TraitId[]
  /** Archetypes this trait would be redundant or contradictory on. */
  notFor: readonly Archetype[]
  apply(p: Profile): Profile
}

function eachStreet(p: Profile, f: (s: PostflopStreetParams, street: StreetPF) => void): Profile {
  const out = cloneProfile(p)
  for (const st of POSTFLOP_STREETS) f(out.postflop[st], st)
  out.traits = [...(p.traits ?? [])]
  return out
}

const tag = (p: Profile, id: TraitId): Profile => {
  if (!p.traits?.includes(id)) p.traits = [...(p.traits ?? []), id]
  return p
}

export const TRAITS: Readonly<Record<TraitId, Trait>> = {
  fitOrFold: {
    id: 'fitOrFold',
    label: 'Fit or fold',
    tell: 'Only bets after the flop when they hit.',
    meaning: 'A bet is a pair or better, and a check is usually giving up.',
    conflictsWith: ['stabber', 'station'],
    notFor: ['MANIAC'],
    apply: (p) =>
      tag(
        eachStreet(p, (s) => {
          s.bluffFreq = Math.min(s.bluffFreq, 0.03)
          s.raiseBluffFreq = Math.min(s.raiseBluffFreq ?? s.bluffFreq, 0.02)
          s.betWhenCheckedTo.air *= 0.1
          s.betWhenCheckedTo.weakDraw *= 0.2
          s.foldToBet.air = Math.max(s.foldToBet.air, 0.9)
          s.foldToBet.weakDraw = Math.max(s.foldToBet.weakDraw, 0.75)
          s.callDownFactor = Math.min(s.callDownFactor, 0.2)
        }),
        'fitOrFold',
      ),
  },

  raisesNearNuts: {
    id: 'raisesNearNuts',
    label: 'Raises the nuts',
    tell: 'Only raises with a very strong hand.',
    meaning: 'A raise after the flop is two pair or better, almost never a draw or a bluff.',
    conflictsWith: [],
    notFor: [],
    apply: (p) =>
      tag(
        eachStreet(p, (s) => {
          // Zero bluff-raises also makes the value-raise selectivity as steep as it goes.
          s.raiseBluffFreq = 0
        }),
        'raisesNearNuts',
      ),
  },

  stabber: {
    id: 'stabber',
    label: 'Stabber',
    tell: 'Bets whenever everyone checks to them.',
    meaning: 'A bet into a checked pot says little about their hand. Their range there is close to everything that saw the flop.',
    conflictsWith: ['fitOrFold'],
    notFor: [],
    apply: (p) =>
      tag(
        eachStreet(p, (s, st) => {
          s.stabWhenCheckedAround = st === 'flop' ? 0.8 : st === 'turn' ? 0.7 : 0.55
        }),
        'stabber',
      ),
  },

  trapper: {
    id: 'trapper',
    label: 'Trapper',
    tell: 'Checks their big hands and waits to check-raise.',
    meaning: 'A check does not mean weak, and a check-raise is the top of their range.',
    conflictsWith: ['donker'],
    notFor: [],
    apply: (p) =>
      tag(
        eachStreet(p, (s) => {
          s.slowplay = Math.max(s.slowplay, 0.65)
          s.checkRaise = Math.max(s.checkRaise, 1) * 2.2
          s.raiseBluffFreq = Math.min(s.raiseBluffFreq ?? s.bluffFreq, 0.04)
        }),
        'trapper',
      ),
  },

  station: {
    id: 'station',
    label: 'Calls down',
    tell: 'Will not fold a pair.',
    meaning: 'Calling ranges stay wide all the way to the river: every pair and draw.',
    conflictsWith: ['fitOrFold'],
    notFor: ['LP'],
    apply: (p) =>
      tag(
        eachStreet(p, (s) => {
          s.callDownFactor = Math.max(s.callDownFactor, 0.85)
          s.betSizeSensitivity *= 0.4
        }),
        'station',
      ),
  },

  sizeTell: {
    id: 'sizeTell',
    label: 'Sizing tell',
    tell: 'Bets bigger with better hands.',
    meaning: 'Small bets are thin or bluffs, and big bets are strong.',
    conflictsWith: [],
    notFor: [],
    apply: (p) =>
      tag(
        eachStreet(p, (s) => {
          s.sizeTell = Math.max(s.sizeTell, 0.9)
        }),
        'sizeTell',
      ),
  },

  givesUpTurn: {
    id: 'givesUpTurn',
    label: 'One and done',
    tell: 'Bets the flop, then gives up on the turn.',
    meaning: 'A turn barrel from them is real, and a turn check after a flop bet is usually air.',
    conflictsWith: [],
    notFor: ['LP', 'TP'],
    apply: (p) =>
      tag(
        eachStreet(p, (s, st) => {
          if (st !== 'flop') s.barrel = Math.min(s.barrel, st === 'turn' ? 0.25 : 0.4)
          if (st !== 'flop') s.bluffFreq *= 0.4
        }),
        'givesUpTurn',
      ),
  },

  donker: {
    id: 'donker',
    label: 'Leads out',
    tell: 'Leads into the preflop raiser when they hit.',
    meaning: 'A lead is weighted to made hands and draws, and a check is weaker than usual.',
    conflictsWith: ['trapper'],
    notFor: [],
    apply: (p) =>
      tag(
        eachStreet(p, (s) => {
          s.donk = Math.max(s.donk, 0.5)
        }),
        'donker',
      ),
  },
}

export const TRAIT_IDS = Object.keys(TRAITS) as TraitId[]

export function traitsOf(p: Profile): Trait[] {
  return (p.traits ?? []).filter((t): t is TraitId => t in TRAITS).map((t) => TRAITS[t as TraitId])
}

/** Apply traits in order, skipping any that conflict with one already applied. */
export function withTraits(p: Profile, ids: readonly TraitId[]): Profile {
  let out = p
  for (const id of ids) {
    const t = TRAITS[id]
    const have = (out.traits ?? []) as TraitId[]
    if (have.includes(id)) continue
    if (have.some((h) => t.conflictsWith.includes(h) || TRAITS[h]?.conflictsWith.includes(id))) continue
    if (t.notFor.includes(out.archetype)) continue
    out = t.apply(out)
  }
  return out
}

/**
 * Deal 0 to 2 compatible traits. About a quarter of opponents get none, because
 * a lot of real players have no single tell worth writing down, and recognising
 * that is part of the skill.
 */
export function dealTraits(p: Profile, rng: Rng): Profile {
  const u = rng.next()
  const count = u < 0.25 ? 0 : u < 0.7 ? 1 : 2
  const pool = TRAIT_IDS.filter((id) => !TRAITS[id].notFor.includes(p.archetype))
  rng.shuffle(pool)
  const chosen: TraitId[] = []
  for (const id of pool) {
    if (chosen.length >= count) break
    if (chosen.some((c) => TRAITS[c].conflictsWith.includes(id) || TRAITS[id].conflictsWith.includes(c))) continue
    chosen.push(id)
  }
  return withTraits(p, chosen)
}
