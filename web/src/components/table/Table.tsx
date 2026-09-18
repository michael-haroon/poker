'use client'

import { AnimatePresence, motion } from 'motion/react'
import type { HandState } from '../../engine/state/types'
import { tableGeometry } from '../../hooks/useTableGeometry'
import { CardRow } from '../ui/PlayingCard'
import { money } from '../../lib/format'
import { Seat, type SeatObservation } from './Seat'
import type { Tag } from '../../scoring/type-id'
import type { SeatView } from '../../store/game-store'
import { gearLabel } from '../../scoring/coaching'

export function Table({
  state,
  seatViews,
  heroSeat,
  fourColour,
  tags,
  revealTypes,
  observations,
  showObservations,
  flaggedSeats,
  focusSeat,
  onFocusSeat,
  revealAll,
}: {
  state: HandState
  seatViews: readonly SeatView[]
  heroSeat: number
  fourColour: boolean
  tags: Record<number, Tag[]>
  /** Show each seat's true type and gear instead of your own tag. */
  revealTypes: boolean
  observations: Record<number, SeatObservation>
  showObservations: boolean
  flaggedSeats: ReadonlySet<number>
  focusSeat: number | null
  onFocusSeat: (seat: number) => void
  revealAll: boolean
}) {
  const placements = tableGeometry(state.seats.length, heroSeat)
  const showdown = state.street === 'complete' || state.street === 'showdown'

  // Chips already swept into the middle, as distinct from bets still in front of
  // players. Showing both is how you read the size of a pot at a real table.
  const inFront = state.seats.reduce((n, s) => n + s.committed, 0)
  const middle = state.pot - inFront

  return (
    <div className="relative mx-auto h-full min-h-[440px] w-full max-w-[1100px]">
      {/* The well: a dark inset you look down into, with a thin rail. */}
      <div className="absolute inset-x-[3%] inset-y-[8%] rounded-[46%/52%] border border-rail/45 table-well" />

      {/* Board and pot sit in the lit centre. */}
      <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-3">
        {state.board.length > 0 ? (
          <CardRow cards={state.board} size="md" fourColour={fourColour} gap="gap-1.5" />
        ) : null}
        {/* Total pot, always. Preflop every chip is still in front of a player, so
            a middle-only figure would read as $0 while $19 was live. */}
        <AnimatePresence>
          {state.pot > 0 ? (
            <motion.div
              key="pot"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-baseline gap-2"
            >
              <span className="w-condensed text-[10px] text-bone-faint">pot</span>
              <span className="tnum text-[19px] font-semibold text-bone">{money(state.pot)}</span>
              {middle > 0 && middle !== state.pot ? (
                <span className="w-condensed tnum text-[10px] text-bone-faint">
                  {money(middle)} collected
                </span>
              ) : null}
            </motion.div>
          ) : null}
        </AnimatePresence>
        {state.pots.length > 1 ? (
          <span className="w-condensed text-[10px] text-bone-dim">
            {state.pots.length} pots: {state.pots.map((p) => money(p.amount)).join(' / ')}
          </span>
        ) : null}
      </div>

      {placements.map((p) => {
        const seat = state.seats[p.seatIndex]!
        const view = seatViews[p.seatIndex]
        if (!view) return null
        const seatTags = tags[p.seatIndex] ?? []
        return (
          <div
            key={p.seatIndex}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${p.left}%`, top: `${p.top}%` }}
          >
            <Seat
              seat={seat}
              name={view.name}
              isActing={state.actingSeat === p.seatIndex}
              isDealer={state.buttonSeat === p.seatIndex}
              showCards={seat.isHero || revealAll || (showdown && wasShown(state, p.seatIndex))}
              fourColour={fourColour}
              tag={seatTags.length > 0 ? seatTags[seatTags.length - 1]! : null}
              revealed={
                revealTypes && view.archetype
                  ? { archetype: view.archetype, gear: view.gear ? gearLabel(view.gear) : null }
                  : null
              }
              observation={observations[p.seatIndex] ?? null}
              showObservation={showObservations && !seat.isHero}
              shiftFlagged={flaggedSeats.has(p.seatIndex)}
              focused={focusSeat === p.seatIndex}
              onOpenDossier={seat.isHero ? undefined : () => onFocusSeat(p.seatIndex)}
            />
          </div>
        )
      })}
    </div>
  )
}

/** A seat's cards are shown only if they were still contesting at the end. */
function wasShown(state: HandState, seatIndex: number): boolean {
  const seat = state.seats[seatIndex]!
  if (seat.status === 'folded' || seat.status === 'out') return false
  const contenders = state.seats.filter((s) => s.status === 'active' || s.status === 'allin')
  return contenders.length > 1
}
