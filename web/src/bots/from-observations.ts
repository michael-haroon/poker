/**
 * Building a bot from a real opponent you logged.
 *
 * The notebook holds whatever you actually noticed, which is never a full
 * parameter set: you might have "plays about half the hands, never raises, calls
 * down with anything" and nothing else. So the mapping picks the archetype your
 * notes most resemble, uses its preset as the scaffold, and overwrites only the
 * fields you actually observed. Everything unobserved stays at the archetype's
 * value rather than being invented.
 */

import type { Bucket } from '../engine/board'
import type { PosGroup } from '../engine/positions'
import { ARCHETYPE_PRESETS } from './archetypes'
import { makeProfile } from './jitter'
import {
  cloneProfile,
  summariseProfile,
  ARCHETYPES,
  type Archetype,
  type Profile,
  type StreetPF,
} from './profile'

export interface ObservedPreflop {
  /** Per position group, if you tracked it that finely. */
  byPosition?: Partial<Record<PosGroup, { vpip?: number; pfr?: number; limp?: number }>>
  /** Overall rates, if you did not. All as fractions, not percentages. */
  vpip?: number
  pfr?: number
  limp?: number
  threeBet?: number
  foldTo3Bet?: number
  coldCall?: number
}

export interface ObservedStreet {
  cbet?: number
  foldToCbet?: number
  foldToBet?: number
  /** Bets and raises divided by calls. */
  aggressionFactor?: number
  checkRaise?: number
}

export interface ObservedTendencies {
  preflop: ObservedPreflop
  postflop: Partial<Record<StreetPF, ObservedStreet>>
  showdown: { wtsd?: number; showsBluffs?: boolean }
  sizing: { openBb?: number; isoBb?: number; cbetPot?: number; notes?: string }
  tells: string[]
}

export interface RealPlayer {
  id: string
  name: string
  venue?: string
  stakes?: string
  createdAt: number
  updatedAt: number
  /** Roughly how many hands you have watched them play. Drives confidence. */
  handsObserved: number
  /** Your own label, if you have committed to one. Used as the scoring truth. */
  archetypeGuess?: Archetype
  notes: string
  observed: ObservedTendencies
  schemaVersion: 1
}

export const emptyTendencies = (): ObservedTendencies => ({
  preflop: {},
  postflop: {},
  showdown: {},
  sizing: {},
  tells: [],
})

export function newRealPlayer(name: string): RealPlayer {
  const now = Date.now()
  return {
    id: `p-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    createdAt: now,
    updatedAt: now,
    handsObserved: 0,
    notes: '',
    observed: emptyTendencies(),
    schemaVersion: 1,
  }
}

/**
 * Archetype fingerprints used for matching.
 *
 * vpip and pfr are the profiles' own nominal parameters, weighted across the
 * seats of a nine-handed table. aggressionFactor and foldToCbet are MEASURED,
 * from `pnpm sim` over thousands of bot-versus-bot hands, because neither falls
 * out of the parameters in closed form. Re-run the simulator if the archetypes
 * change.
 */
interface Fingerprint {
  vpip: number
  raiseShare: number
  aggressionFactor: number
  foldToCbet: number
  wtsd: number
}

const FINGERPRINTS: Readonly<Record<Archetype, Fingerprint>> = {
  LP: { vpip: 0.55, raiseShare: 0.09, aggressionFactor: 0.19, foldToCbet: 0.17, wtsd: 0.42 },
  MANIAC: { vpip: 0.66, raiseShare: 0.8, aggressionFactor: 4.25, foldToCbet: 0.14, wtsd: 0.4 },
  LAG: { vpip: 0.38, raiseShare: 0.86, aggressionFactor: 2.88, foldToCbet: 0.32, wtsd: 0.28 },
  TP: { vpip: 0.15, raiseShare: 0.33, aggressionFactor: 0.47, foldToCbet: 0.36, wtsd: 0.24 },
  TAG: { vpip: 0.21, raiseShare: 0.88, aggressionFactor: 2.0, foldToCbet: 0.34, wtsd: 0.26 },
}

interface Axes {
  vpip?: number
  raiseShare?: number
  aggressionFactor?: number
  foldToCbet?: number
  wtsd?: number
}

/** Pull the comparable axes out of whatever the notebook happens to contain. */
export function observedAxes(o: ObservedTendencies): Axes {
  const vpip = o.preflop.vpip ?? averageByPosition(o, 'vpip')
  const pfr = o.preflop.pfr ?? averageByPosition(o, 'pfr')
  const flop = o.postflop.flop ?? {}
  const af =
    flop.aggressionFactor ??
    o.postflop.turn?.aggressionFactor ??
    o.postflop.river?.aggressionFactor
  const foldToCbet = flop.foldToCbet ?? flop.foldToBet ?? o.postflop.turn?.foldToBet
  return {
    vpip: vpip ?? undefined,
    raiseShare: vpip && vpip > 0.01 && pfr !== undefined ? Math.min(1, pfr / vpip) : undefined,
    aggressionFactor: af,
    foldToCbet,
    wtsd: o.showdown.wtsd,
  }
}

function averageByPosition(o: ObservedTendencies, key: 'vpip' | 'pfr'): number | undefined {
  const by = o.preflop.byPosition
  if (!by) return undefined
  // Weighted by how many seats fall in each group at a nine-handed table.
  const weights: Record<PosGroup, number> = { EP: 3, MP: 2, LP: 2, SB: 1, BB: 1 }
  let sum = 0
  let total = 0
  for (const g of Object.keys(weights) as PosGroup[]) {
    const v = by[g]?.[key]
    if (v === undefined) continue
    sum += v * weights[g]
    total += weights[g]
  }
  return total > 0 ? sum / total : undefined
}

export interface ArchetypeMatch {
  archetype: Archetype
  /** 0 is a perfect match. */
  distance: number
  /** Which axes the match was actually based on. */
  axesUsed: string[]
  ranked: { archetype: Archetype; distance: number }[]
}

/**
 * Closest archetype over whichever axes were observed. Looseness and the share of
 * hands raised carry the most weight because they are the two axes the playbook
 * builds everything else on.
 */
export function nearestArchetype(o: ObservedTendencies): ArchetypeMatch {
  const axes = observedAxes(o)
  const weights: Record<keyof Axes, number> = {
    vpip: 2.4,
    raiseShare: 2.0,
    aggressionFactor: 1.4,
    foldToCbet: 1.0,
    wtsd: 0.6,
  }
  // Aggression factor is unbounded; squash it so one wild number cannot dominate.
  const squash = (af: number) => Math.min(1, af / 4)

  const used: (keyof Axes)[] = []
  for (const k of Object.keys(weights) as (keyof Axes)[]) {
    if (axes[k] !== undefined) used.push(k)
  }

  const ranked = ARCHETYPES.map((a) => {
    const f = FINGERPRINTS[a]
    let sum = 0
    let wTotal = 0
    for (const k of used) {
      const w = weights[k]
      const observedValue = k === 'aggressionFactor' ? squash(axes[k]!) : axes[k]!
      const fingerValue = k === 'aggressionFactor' ? squash(f[k]) : f[k]
      sum += w * (observedValue - fingerValue) ** 2
      wTotal += w
    }
    return { archetype: a, distance: wTotal > 0 ? Math.sqrt(sum / wTotal) : Infinity }
  }).sort((x, y) => x.distance - y.distance)

  return {
    archetype: used.length > 0 ? ranked[0]!.archetype : 'LP',
    distance: ranked[0]!.distance,
    axesUsed: used as string[],
    ranked,
  }
}

export type Confidence = 'none' | 'low' | 'medium' | 'high'

export function confidenceFor(handsObserved: number, axesUsed: number): Confidence {
  if (handsObserved < 15 || axesUsed === 0) return 'none'
  if (handsObserved < 40 || axesUsed < 2) return 'low'
  if (handsObserved < 120 || axesUsed < 3) return 'medium'
  return 'high'
}

export const CONFIDENCE_NOTE: Readonly<Record<Confidence, string>> = {
  none: 'Too little to go on. This will play as the nearest archetype until you log more.',
  low: 'Thin. The parts you logged are used; the rest comes from the nearest archetype.',
  medium: 'Reasonable. Enough to play recognisably like them in the spots you tracked.',
  high: 'Solid. Most of their game is coming from your own observations.',
}

export interface DerivedProfile {
  profile: Profile
  match: ArchetypeMatch
  confidence: Confidence
  /** Which parameters came from observation rather than the archetype. */
  fromObservation: string[]
}

/**
 * Turn a notebook entry into a playable opponent.
 *
 * Unobserved position groups are scaled by the archetype's own positional shape,
 * so a player you only watched from late position still tightens up early the way
 * that type of player does.
 */
export function profileFromObservations(player: RealPlayer): DerivedProfile {
  const match = nearestArchetype(player.observed)
  const base = player.archetypeGuess ?? match.archetype
  // Seeded on the player id so the same notebook entry always plays the same.
  const seed = hashString(player.id)
  const profile = cloneProfile(makeProfile(base, seed, { name: player.name, id: player.id, spread: 0.08 }))
  profile.realPlayerId = player.id
  const o = player.observed
  const used: string[] = []
  const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

  // --- Preflop ------------------------------------------------------------
  const preset = ARCHETYPE_PRESETS[base].preflop
  const groups: PosGroup[] = ['EP', 'MP', 'LP', 'SB', 'BB']
  const presetSummary = summariseProfile({ ...profile, preflop: preset } as Profile)

  const overallVpip = o.preflop.vpip ?? averageByPosition(o, 'vpip')
  if (overallVpip !== undefined && presetSummary.vpip > 0.01) {
    // Scale the whole positional curve so the average matches what you saw.
    const factor = overallVpip / presetSummary.vpip
    for (const g of groups) profile.preflop.vpip[g] = clamp01(preset.vpip[g] * factor)
    used.push('how often they play')
  }
  const overallPfr = o.preflop.pfr ?? averageByPosition(o, 'pfr')
  if (overallPfr !== undefined && presetSummary.pfr > 0.005) {
    const factor = overallPfr / presetSummary.pfr
    for (const g of groups) profile.preflop.pfr[g] = clamp01(preset.pfr[g] * factor)
    used.push('how often they raise')
  }
  // Anything you tracked per position overrides the scaled curve.
  if (o.preflop.byPosition) {
    for (const g of groups) {
      const seen = o.preflop.byPosition[g]
      if (!seen) continue
      if (seen.vpip !== undefined) profile.preflop.vpip[g] = clamp01(seen.vpip)
      if (seen.pfr !== undefined) profile.preflop.pfr[g] = clamp01(seen.pfr)
    }
    used.push('position-by-position rates')
  }
  for (const g of groups) {
    if (profile.preflop.pfr[g] > profile.preflop.vpip[g]) {
      profile.preflop.pfr[g] = profile.preflop.vpip[g]
    }
  }

  if (o.preflop.limp !== undefined) {
    // A habitual limper, expressed as willingness to come in without raising.
    profile.preflop.limpBehind = clamp01(o.preflop.limp * 2)
    profile.preflop.isoRaise = clamp01(1 - o.preflop.limp * 1.6)
    used.push('limping')
  }
  if (o.preflop.threeBet !== undefined) {
    profile.preflop.threeBet = clamp01(o.preflop.threeBet)
    used.push('3-betting')
  }
  if (o.preflop.foldTo3Bet !== undefined) {
    profile.preflop.foldTo3Bet = clamp01(o.preflop.foldTo3Bet)
    used.push('folding to 3-bets')
  }
  if (o.preflop.coldCall !== undefined) {
    profile.preflop.coldCall = clamp01(o.preflop.coldCall)
    used.push('calling raises')
  }

  // --- Postflop -----------------------------------------------------------
  const streets: StreetPF[] = ['flop', 'turn', 'river']
  const observedStreets = streets.filter((s) => o.postflop[s] !== undefined)
  for (const street of streets) {
    // A street you did not track borrows from the nearest one you did.
    const source = o.postflop[street] ?? (observedStreets.length > 0 ? o.postflop[observedStreets[0]!] : undefined)
    if (!source) continue
    const p = profile.postflop[street]
    const borrowed = o.postflop[street] === undefined

    if (source.cbet !== undefined) {
      p.cbet = clamp01(source.cbet)
      if (!borrowed) used.push(`${street} continuation betting`)
    }
    if (source.checkRaise !== undefined) p.checkRaise = clamp01(source.checkRaise * 2)

    const fold = source.foldToCbet ?? source.foldToBet
    if (fold !== undefined) {
      // Shift the whole fold curve to hit the observed average on the hands that
      // actually face a decision, keeping the shape of the archetype.
      const marginal: Bucket[] = ['air', 'weakDraw', 'weakPair', 'midPair']
      const current = marginal.reduce((n, b) => n + p.foldToBet[b], 0) / marginal.length
      if (current > 0.01) {
        const factor = clamp01(fold) / current
        for (const b of Object.keys(p.foldToBet) as Bucket[]) {
          p.foldToBet[b] = clamp01(p.foldToBet[b] * factor)
        }
      }
      // A player who does not fold is a calling station, whatever else is true.
      p.callDownFactor = clamp01(1 - clamp01(fold) * 2.2)
      if (!borrowed) used.push(`${street} folding`)
    }

    if (source.aggressionFactor !== undefined) {
      const target = Math.min(6, Math.max(0, source.aggressionFactor))
      const scale = clamp01(target / Math.max(0.2, FINGERPRINTS[base].aggressionFactor)) * 1.4
      for (const b of Object.keys(p.betWhenCheckedTo) as Bucket[]) {
        p.betWhenCheckedTo[b] = clamp01(p.betWhenCheckedTo[b] * Math.max(0.2, scale))
      }
      p.raiseVsBet = clamp01(p.raiseVsBet * Math.max(0.2, scale))
      // Bluffing is what separates aggression from value betting.
      p.bluffFreq = clamp01(p.bluffFreq * Math.max(0.15, scale))
      if (!borrowed) used.push(`${street} aggression`)
    }
  }

  // --- Showdown and sizing ------------------------------------------------
  if (o.showdown.wtsd !== undefined) {
    profile.showdown.wtsd = clamp01(o.showdown.wtsd)
    used.push('how often they see showdowns')
  }
  if (o.showdown.showsBluffs !== undefined) profile.showdown.showsBluffs = o.showdown.showsBluffs

  if (o.sizing.openBb !== undefined && o.sizing.openBb > 1) {
    profile.preflop.openSize = {
      kind: 'bb',
      options: [
        { v: o.sizing.openBb, p: 0.6 },
        { v: o.sizing.openBb + 1, p: 0.25 },
        { v: Math.max(2, o.sizing.openBb - 1), p: 0.15 },
      ],
    }
    used.push('opening size')
  }
  if (o.sizing.isoBb !== undefined && o.sizing.isoBb > 1) {
    profile.preflop.isoSize = {
      kind: 'bb',
      options: [
        { v: o.sizing.isoBb, p: 0.6 },
        { v: o.sizing.isoBb + 2, p: 0.4 },
      ],
    }
    used.push('isolation size')
  }
  if (o.sizing.cbetPot !== undefined && o.sizing.cbetPot > 0) {
    const f = Math.min(2, o.sizing.cbetPot)
    for (const street of streets) {
      profile.postflop[street].betSize = {
        kind: 'pot-fraction',
        options: [
          { v: f, p: 0.55 },
          { v: Math.min(2, f * 1.35), p: 0.25 },
          { v: Math.max(0.2, f * 0.7), p: 0.2 },
        ],
      }
    }
    used.push('bet sizing')
  }

  return {
    profile,
    match,
    confidence: confidenceFor(player.handsObserved, match.axesUsed.length),
    fromObservation: [...new Set(used)],
  }
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
