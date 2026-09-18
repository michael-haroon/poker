'use client'

/**
 * Seat placement around the table.
 *
 * Hero sits at the bottom centre and the seats run to hero's left, which on
 * screen is to the right, because at a real table your left hand points that way.
 * Getting this backwards makes position impossible to feel.
 */

export interface SeatPlacement {
  seatIndex: number
  /** Percentage offsets into the table box. */
  left: number
  top: number
  /** Which way the seat's bet chips sit relative to the seat plate. */
  betSide: 'above' | 'below' | 'left' | 'right'
}

export function tableGeometry(seats: number, heroSeat: number): SeatPlacement[] {
  const out: SeatPlacement[] = []
  const rx = 44
  const ry = 34
  for (let i = 0; i < seats; i++) {
    const offset = (i - heroSeat + seats) % seats
    // Start at the bottom (90 degrees) and walk clockwise on screen.
    const deg = 90 - (offset * 360) / seats
    const rad = (deg * Math.PI) / 180
    const left = 50 + rx * Math.cos(rad)
    const top = 50 + ry * Math.sin(rad)
    // Bets always sit toward the middle of the table.
    const betSide: SeatPlacement['betSide'] =
      top > 68 ? 'above' : top < 32 ? 'below' : left > 50 ? 'left' : 'right'
    out.push({ seatIndex: i, left, top, betSide })
  }
  return out
}
