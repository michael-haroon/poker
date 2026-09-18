'use client'

import { motion } from 'motion/react'
import type { Card } from '../../engine/cards'
import { rankLabel, suitGlyph, suitKey } from '../../lib/format'

const SUIT_COLOUR: Record<'c' | 'd' | 'h' | 's', string> = {
  c: 'text-suit-c',
  d: 'text-suit-d',
  h: 'text-suit-h',
  s: 'text-suit-s',
}

const SIZES = {
  sm: { box: 'h-9 w-6.5 text-[13px]', suit: 'text-[11px]' },
  md: { box: 'h-13 w-9.5 text-[19px]', suit: 'text-[15px]' },
  lg: { box: 'h-17 w-12 text-[25px]', suit: 'text-[19px]' },
} as const

export type CardSize = keyof typeof SIZES

export function PlayingCard({
  card,
  size = 'md',
  fourColour = true,
  dimmed = false,
}: {
  card: Card
  size?: CardSize
  fourColour?: boolean
  dimmed?: boolean
}) {
  const s = SIZES[size]
  const key = suitKey(card)
  const colour = fourColour ? SUIT_COLOUR[key] : key === 'h' || key === 'd' ? 'text-suit-h' : 'text-suit-s'
  return (
    <div
      className={`flex ${s.box} shrink-0 flex-col items-center justify-center rounded-[var(--radius-plate)] bg-bone leading-none ${
        dimmed ? 'opacity-45' : ''
      }`}
      style={{ boxShadow: '0 1px 2px rgb(0 0 0 / 0.45)' }}
    >
      <span className={`w-semi font-semibold ${colour}`}>{rankLabel(card)}</span>
      <span className={`${s.suit} ${colour} -mt-0.5`}>{suitGlyph(card)}</span>
    </div>
  )
}

/** Face-down card. Opponent holdings stay hidden until a showdown. */
export function CardBack({ size = 'md' }: { size?: CardSize }) {
  const s = SIZES[size]
  return (
    <div
      className={`${s.box} shrink-0 rounded-[var(--radius-plate)] border border-rail/60`}
      style={{
        background:
          'repeating-linear-gradient(135deg, #2c3a41 0px, #2c3a41 2px, #222d33 2px, #222d33 4px)',
      }}
    />
  )
}

/** A hand of cards, dealt in with a stagger. The deal is the one moment of
    non-interactive motion in the app. */
export function CardRow({
  cards,
  size = 'md',
  fourColour = true,
  gap = 'gap-1',
  animate = true,
}: {
  cards: readonly Card[]
  size?: CardSize
  fourColour?: boolean
  gap?: string
  animate?: boolean
}) {
  return (
    <div className={`flex ${gap}`}>
      {cards.map((c, i) => (
        <motion.div
          key={`${c}-${i}`}
          initial={animate ? { opacity: 0, y: -14, rotateY: 80 } : false}
          animate={{ opacity: 1, y: 0, rotateY: 0 }}
          transition={{ duration: 0.22, delay: animate ? i * 0.05 : 0, ease: [0.2, 0.7, 0.3, 1] }}
        >
          <PlayingCard card={c} size={size} fourColour={fourColour} />
        </motion.div>
      ))}
    </div>
  )
}
