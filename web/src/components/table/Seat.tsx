'use client'

import { motion } from 'motion/react'
import type { SeatState } from '../../engine/state/types'
import { POSITION_LABELS, POSITION_NAMES } from '../../engine/positions'
import { ARCHETYPE_LABELS, ARCHETYPE_SHORT, type Archetype } from '../../bots/profile'
import { CardBack, CardRow } from '../ui/PlayingCard'
import { BetStack } from '../ui/Chip'
import { money } from '../../lib/format'
import type { Tag } from '../../scoring/type-id'

export interface SeatObservation {
  /** Hands this opponent was dealt in while you watched. */
  handsSeen: number
  /** Hands they voluntarily put money in. */
  entered: number
  /** Hands they raised before the flop. */
  raised: number
}

export function Seat({
  seat,
  name,
  isActing,
  isDealer,
  showCards,
  fourColour,
  tag,
  revealed,
  observation,
  showObservation,
  shiftFlagged,
  onOpenDossier,
  focused,
}: {
  seat: SeatState
  name: string
  isActing: boolean
  isDealer: boolean
  showCards: boolean
  fourColour: boolean
  tag: Tag | null
  /**
   * The seat's true type and gear, given rather than deduced. Set only in the
   * play-known drill, where identifying is not the exercise.
   */
  revealed: { archetype: Archetype; gear: string | null } | null
  observation: SeatObservation | null
  showObservation: boolean
  shiftFlagged: boolean
  onOpenDossier?: () => void
  focused: boolean
}) {
  const folded = seat.status === 'folded'
  const out = seat.status === 'out'
  if (out) return null

  const interactive = !seat.isHero && onOpenDossier

  return (
    <div className="flex flex-col items-center">
      {/* Cards tuck against the top of the plate, the way they sit on a table in
          front of a player, rather than floating above it. */}
      <div className={`flex items-end ${seat.isHero ? '-mb-1.5' : '-mb-1'}`}>
        {seat.holeCards ? (
          showCards ? (
            <CardRow cards={seat.holeCards} size={seat.isHero ? 'lg' : 'sm'} fourColour={fourColour} />
          ) : folded ? (
            <div className="flex gap-1 opacity-30">
              <CardBack size="sm" />
              <CardBack size="sm" />
            </div>
          ) : (
            <div className="flex gap-1">
              <CardBack size="sm" />
              <CardBack size="sm" />
            </div>
          )
        ) : null}
      </div>

      <motion.button
        type="button"
        disabled={!interactive}
        style={{ zIndex: 1 }}
        onClick={onOpenDossier}
        animate={{ opacity: folded ? 0.42 : 1 }}
        transition={{ duration: 0.2 }}
        className={`relative w-[104px] rounded-[var(--radius-plate)] border px-2 py-1.5 text-left transition-colors ${
          isActing
            ? 'border-amber bg-slate-high'
            : focused
              ? 'border-amber-dim bg-slate-high'
              : 'border-rail-soft bg-slate-low'
        } ${interactive ? 'cursor-pointer hover:border-rail' : 'cursor-default'}`}
      >
        <div className="flex items-baseline justify-between gap-1">
          <span className="w-condensed truncate text-[12px] font-semibold text-bone">{name}</span>
          <span className="w-condensed text-[10px] text-bone-faint" title={POSITION_NAMES[seat.position]}>
            {POSITION_LABELS[seat.position]}
          </span>
        </div>
        <div className="mt-0.5 flex items-baseline justify-between gap-1">
          <span className="w-condensed tnum text-[13px] font-medium text-bone">
            {seat.status === 'allin' ? 'all in' : money(seat.stack)}
          </span>
          {revealed ? (
            <span
              title={ARCHETYPE_LABELS[revealed.archetype]}
              className="w-condensed rounded-[1px] bg-amber-dim/35 px-1 text-[10px] font-semibold text-amber"
            >
              {ARCHETYPE_SHORT[revealed.archetype]}
            </span>
          ) : tag ? (
            <span className="w-condensed rounded-[1px] bg-amber-dim/35 px-1 text-[10px] font-semibold text-amber">
              {ARCHETYPE_SHORT[tag.archetype]}
            </span>
          ) : !seat.isHero ? (
            <span className="w-condensed text-[10px] text-bone-faint">?</span>
          ) : null}
        </div>

        {/* A gear change is the thing you would have to spot for yourself in the
            full exercise, so when types are given this is given too. */}
        {revealed?.gear ? (
          <div className="mt-1 border-t border-amber-dim/40 pt-1">
            <span className="w-condensed text-[10px] text-amber">{revealed.gear}</span>
          </div>
        ) : null}

        {/* What you have actually observed, which is all a real read is built on. */}
        {showObservation && observation && observation.handsSeen >= 4 ? (
          <div className="mt-1 border-t border-rail-soft/70 pt-1">
            <span className="w-condensed tnum text-[10px] text-amber/85">
              in {observation.entered}/{observation.handsSeen}
              {observation.raised > 0 ? ` · raised ${observation.raised}` : ''}
            </span>
          </div>
        ) : null}

        {shiftFlagged ? (
          <span
            className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-amber"
            title="You flagged a gear change on this seat"
          />
        ) : null}
      </motion.button>

      <div className="mt-1 flex h-5 items-center gap-2">
        {isDealer ? (
          <motion.span
            layoutId="dealer-button"
            className="flex h-4 w-4 items-center justify-center rounded-full bg-bone text-[9px] font-bold text-slate"
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          >
            D
          </motion.span>
        ) : null}
        <BetStack amount={seat.committed} />
      </div>
    </div>
  )
}
