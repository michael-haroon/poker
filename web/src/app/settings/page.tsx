'use client'

import Link from 'next/link'
import { useGame } from '../../store/game-store'
import { useSettings, DEFAULT_SETTINGS } from '../../store/settings-store'
import { ARCHETYPES, ARCHETYPE_BLURB, ARCHETYPE_LABELS } from '../../bots/profile'
import type { GearFrequency } from '../../bots/modes'

export default function SettingsPage() {
  const s = useSettings()
  const game = useGame()

  const seatsUsed = Object.values(s.composition.archetypes).reduce((a, b) => a + b, 0)
  const seatsNeeded = s.seats - 1

  const restart = () => {
    game.startSession(useSettings.getState())
  }

  return (
    <main className="mx-auto flex max-w-[760px] flex-col gap-8 px-5 py-8">
      <header className="flex items-baseline justify-between">
        <h1 className="text-[20px] font-semibold text-bone">Settings</h1>
        <Link
          href="/train"
          className="text-[12px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
        >
          Back to the table
        </Link>
      </header>

      <Section title="The game" note="Live cash, in dollars, the way you actually play it.">
        <Row label="Stakes">
          <div className="flex gap-1.5">
            {[
              [1, 2],
              [1, 3],
              [2, 5],
            ].map(([sb, bb]) => (
              <Chip
                key={`${sb}-${bb}`}
                selected={s.sb === sb && s.bb === bb}
                onClick={() => s.setStakes(sb!, bb!)}
              >
                ${sb}/${bb}
              </Chip>
            ))}
          </div>
        </Row>

        <Row label="Table size">
          <div className="flex gap-1.5">
            {([9, 6] as const).map((n) => (
              <Chip key={n} selected={s.seats === n} onClick={() => s.set('seats', n)}>
                {n}-handed
              </Chip>
            ))}
          </div>
        </Row>

        <Row
          label="Your buy-in"
          note="The session review's first recommendation: buy in for 100 big blinds or more."
        >
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={40}
              max={300}
              step={10}
              value={s.heroBuyInBb}
              onChange={(e) => s.set('heroBuyInBb', Number(e.target.value))}
              className="h-1 w-48 cursor-pointer appearance-none rounded bg-rail-soft accent-amber"
            />
            <span className="tnum text-[13px] text-bone">
              {s.heroBuyInBb}bb (${s.heroBuyInBb * s.bb})
            </span>
            {s.heroBuyInBb < 100 ? (
              <span className="text-[11px] text-flag">Short stacking throws away your edge.</span>
            ) : null}
          </div>
        </Row>

        <Row label="Straddle">
          <div className="flex gap-1.5">
            <Chip selected={s.straddle === null} onClick={() => s.set('straddle', null)}>
              None
            </Chip>
            <Chip selected={s.straddle === s.bb * 2} onClick={() => s.set('straddle', s.bb * 2)}>
              ${s.bb * 2}
            </Chip>
          </div>
        </Row>
      </Section>

      <Section
        title="Who you are playing"
        note={`Pick the mix at the table. ${seatsUsed} of ${seatsNeeded} seats filled.`}
      >
        {ARCHETYPES.map((a) => (
          <Row key={a} label={ARCHETYPE_LABELS[a]} note={ARCHETYPE_BLURB[a]}>
            <div className="flex items-center gap-2">
              <Stepper
                value={s.composition.archetypes[a]}
                onChange={(v) =>
                  s.set('composition', {
                    ...s.composition,
                    archetypes: { ...s.composition.archetypes, [a]: Math.max(0, v) },
                  })
                }
              />
            </div>
          </Row>
        ))}
        {seatsUsed !== seatsNeeded ? (
          <p className="text-[11px] text-bone-dim">
            {seatsUsed < seatsNeeded
              ? `${seatsNeeded - seatsUsed} empty seat${seatsNeeded - seatsUsed === 1 ? '' : 's'} will be filled with stations.`
              : `${seatsUsed - seatsNeeded} too many; the extras will not be seated.`}
          </p>
        ) : null}
      </Section>

      <Section
        title="Gear changes"
        note="How often opponents change how they are playing. This is the hardest thing to read and the most valuable."
      >
        <Row label="Frequency">
          <div className="flex gap-1.5">
            {(['off', 'rare', 'normal', 'frequent'] as GearFrequency[]).map((g) => (
              <Chip key={g} selected={s.gearFrequency === g} onClick={() => s.set('gearFrequency', g)}>
                {g}
              </Chip>
            ))}
          </div>
        </Row>
      </Section>

      <Section title="How it plays">
        <Row label="Pause after each hand">
          <Toggle
            checked={s.stopAtEndOfHand}
            onChange={(v) => s.set('stopAtEndOfHand', v)}
            label="Stop for review instead of dealing straight on"
          />
        </Row>
        <Row
          label="Keep watching after you fold"
          note="Showdowns are the only labelled training data live poker gives you. Do not look away from one."
        >
          <Toggle
            checked={s.watchFoldedHands}
            onChange={(v) => s.set('watchFoldedHands', v)}
            label="Play folded hands out"
          />
        </Row>
        <Row label="Feedback">
          <div className="flex gap-1.5">
            {(['instant', 'endOfHand'] as const).map((t) => (
              <Chip key={t} selected={s.feedbackTiming === t} onClick={() => s.set('feedbackTiming', t)}>
                {t === 'instant' ? 'After every action' : 'At the end of the hand'}
              </Chip>
            ))}
          </div>
        </Row>
        <Row label="Four-colour deck">
          <Toggle
            checked={s.fourColourDeck}
            onChange={(v) => s.set('fourColourDeck', v)}
            label="A colour per suit"
          />
        </Row>
      </Section>

      <Section
        title="How the numbers are worked out"
        note="The value of each option is showdown equity against what that opponent actually holds, plus one street of fold equity. It does not price later streets."
      >
        <Row
          label="Adjust for position"
          note="Discounts your equity out of position and adds a little in position, standing in for the streets the model does not price. A heuristic, not a measurement."
        >
          <Toggle
            checked={s.useRealisationFactor}
            onChange={(v) => s.set('useRealisationFactor', v)}
            label="Apply the position adjustment"
          />
        </Row>
      </Section>

      <div className="flex flex-wrap items-center gap-3 border-t border-rail-soft pt-5">
        <button
          type="button"
          onClick={restart}
          className="rounded-[var(--radius-control)] border border-bone-faint bg-bone px-4 py-2 text-[13px] font-medium text-slate hover:bg-white"
        >
          Start a new session with these settings
        </button>
        <button
          type="button"
          onClick={() => s.reset()}
          className="text-[12px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
        >
          Reset everything to defaults
        </button>
        <span className="w-condensed ml-auto text-[11px] text-bone-faint">
          Changes apply to the next session, except speed and pausing.
        </span>
      </div>
    </main>
  )
}

function Section({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[15px] font-semibold text-bone">{title}</h2>
        {note ? <p className="mt-0.5 max-w-[62ch] text-[12px] text-bone-dim">{note}</p> : null}
      </div>
      <div className="flex flex-col divide-y divide-rail-soft/60 border-t border-rail-soft/60">
        {children}
      </div>
    </section>
  )
}

function Row({
  label,
  note,
  children,
}: {
  label: string
  note?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 py-2.5">
      <div className="max-w-[40ch]">
        <div className="text-[13px] text-bone">{label}</div>
        {note ? <p className="mt-0.5 text-[11px] text-bone-dim">{note}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function Chip({
  children,
  selected,
  onClick,
}: {
  children: React.ReactNode
  selected: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-[var(--radius-control)] border px-2.5 py-1 text-[12px] transition-colors ${
        selected ? 'border-amber bg-amber-dim/25 text-bone' : 'border-rail-soft text-bone-dim hover:border-rail'
      }`}
    >
      {children}
    </button>
  )
}

function Stepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => onChange(value - 1)}
        className="h-6 w-6 rounded-[var(--radius-control)] border border-rail-soft text-bone-dim hover:border-rail hover:text-bone"
        aria-label="One fewer"
      >
        −
      </button>
      <span className="tnum w-5 text-center text-[13px] text-bone">{value}</span>
      <button
        type="button"
        onClick={() => onChange(value + 1)}
        className="h-6 w-6 rounded-[var(--radius-control)] border border-rail-soft text-bone-dim hover:border-rail hover:text-bone"
        aria-label="One more"
      >
        +
      </button>
    </div>
  )
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-bone-dim">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-amber"
      />
      {label}
    </label>
  )
}
