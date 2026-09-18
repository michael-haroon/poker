/**
 * Table positions. Positions are assigned to the seats dealt into the hand, in
 * order starting one seat left of the button, so a busted seat does not shift
 * everyone else's label.
 */

export type Position = 'SB' | 'BB' | 'UTG' | 'UTG1' | 'UTG2' | 'LJ' | 'HJ' | 'CO' | 'BTN'

/** Coarse grouping used by bot profiles: parameters vary by group, not by seat. */
export type PosGroup = 'EP' | 'MP' | 'LP' | 'SB' | 'BB'

export const POSITION_LABELS: Readonly<Record<Position, string>> = {
  SB: 'SB',
  BB: 'BB',
  UTG: 'UTG',
  UTG1: 'UTG+1',
  UTG2: 'UTG+2',
  LJ: 'LJ',
  HJ: 'HJ',
  CO: 'CO',
  BTN: 'BTN',
}

export const POSITION_NAMES: Readonly<Record<Position, string>> = {
  SB: 'Small Blind',
  BB: 'Big Blind',
  UTG: 'Under the Gun',
  UTG1: 'Under the Gun +1',
  UTG2: 'Under the Gun +2',
  LJ: 'Lojack',
  HJ: 'Hijack',
  CO: 'Cutoff',
  BTN: 'Button',
}

/**
 * Position order starting one seat left of the button, for a given number of
 * players dealt in. Heads up is the standard exception: the button is the small
 * blind.
 */
export function positionOrder(players: number): Position[] {
  switch (players) {
    case 2:
      return ['BB', 'BTN'] // button posts the small blind and acts last postflop
    case 3:
      return ['SB', 'BB', 'BTN']
    case 4:
      return ['SB', 'BB', 'CO', 'BTN']
    case 5:
      return ['SB', 'BB', 'HJ', 'CO', 'BTN']
    case 6:
      return ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN']
    case 7:
      return ['SB', 'BB', 'UTG', 'LJ', 'HJ', 'CO', 'BTN']
    case 8:
      return ['SB', 'BB', 'UTG', 'UTG1', 'LJ', 'HJ', 'CO', 'BTN']
    case 9:
      return ['SB', 'BB', 'UTG', 'UTG1', 'UTG2', 'LJ', 'HJ', 'CO', 'BTN']
    default:
      throw new Error(`unsupported player count: ${players}`)
  }
}

export const POS_GROUP: Readonly<Record<Position, PosGroup>> = {
  UTG: 'EP',
  UTG1: 'EP',
  UTG2: 'EP',
  LJ: 'MP',
  HJ: 'MP',
  CO: 'LP',
  BTN: 'LP',
  SB: 'SB',
  BB: 'BB',
}

export const posGroupOf = (p: Position): PosGroup => POS_GROUP[p]

/** Seats in acting order for a street, starting from `from`, wrapping around. */
export function seatOrder(seats: number, from: number): number[] {
  const out: number[] = []
  for (let i = 0; i < seats; i++) out.push((from + i) % seats)
  return out
}

/** How many seats act after this one preflop; a crude "how late am I" measure. */
export const POSITION_RANK: Readonly<Record<Position, number>> = {
  UTG: 0,
  UTG1: 1,
  UTG2: 2,
  LJ: 3,
  HJ: 4,
  CO: 5,
  BTN: 6,
  SB: 7,
  BB: 8,
}
