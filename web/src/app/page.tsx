'use client'

import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useMemo } from 'react'
import {
  MODE_BLURB,
  MODE_LABELS,
  STACK_DEPTHS,
  STACK_DEPTH_NOTES,
  START_STREET_LABELS,
  useSettings,
  type StartStreet,
  type TrainerMode,
} from '../store/settings-store'
import { useGame } from '../store/game-store'
import { POSITION_LABELS, POSITION_NAMES, positionOrder, type Position } from '../engine/positions'
import { ARCHETYPE_LABELS, ARCHETYPES } from '../bots/profile'
import type { GearFrequency } from '../bots/modes'

/**
 * The setup screen. You choose the drill before you sit down, because "I have
 * twenty minutes and I want to work on folding to rocks" is a different session
 * from "deal me a table and let me work out who everyone is".
 */
export default function SetupPage() {
  const router = useRouter()
  const settings = useSettings()
  const startSession = useGame((s) => s.startSession)
  const liveSession = useGame((s) => s.session)
  const handsPlayed = useGame((s) => s.stats.hands)

  const positions = useMemo(() => positionOrder(settings.seats), [settings.seats])
  const seatsFilled = ARCHETYPES.reduce((n, a) => n + settings.composition.archetypes[a], 0)

  const begin = () => {
    startSession(useSettings.getState())
    router.push('/train')
  }

  return (
    <main className="mx-auto flex max-w-[880px] flex-col gap-9 px-5 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[30px] leading-none font-semibold tracking-tight text-bone">Reads</h1>
          <p className="mt-2 max-w-[60ch] text-[13px] text-bone-dim">
            Practise working out who you are playing against and what they are
            holding, against opponents who change how they play.
          </p>
        </div>
        <nav className="flex items-center gap-4 text-[12px]">
          <Link href="/build" className="text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone">
            Range builder
          </Link>
          <Link href="/odds" className="text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone">
            Pot odds drill
          </Link>
          <Link href="/notebook" className="text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone">
            Opponents
          </Link>
          <Link href="/stats" className="text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone">
            Progress
          </Link>
          <Link href="/settings" className="text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone">
            Settings
          </Link>
        </nav>
      </header>

      <Field
        label="What are you working on"
        note="The first choice, because it decides whether the reads are the exercise or the given."
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {(['readAndPlay', 'playKnown'] as TrainerMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => settings.set('mode', m)}
              className={`flex flex-col gap-1.5 rounded-[var(--radius-plate)] border p-3 text-left transition-colors ${
                settings.mode === m
                  ? 'border-amber bg-amber-dim/15'
                  : 'border-rail-soft hover:border-rail'
              }`}
            >
              <span className={`text-[14px] font-semibold ${settings.mode === m ? 'text-bone' : 'text-bone-dim'}`}>
                {MODE_LABELS[m]}
              </span>
              <span className="text-[11px] leading-snug text-bone-dim">{MODE_BLURB[m]}</span>
            </button>
          ))}
        </div>
      </Field>

      <Field
        label="Where you sit"
        note="Drill one seat to work on it, or let the button move round as it does at a table. With a seat fixed, the opponents rotate around you instead."
      >
        <div className="flex flex-wrap gap-1.5">
          <Chip
            selected={settings.heroPosition === 'rotate'}
            onClick={() => settings.set('heroPosition', 'rotate')}
          >
            Every seat
          </Chip>
          {positions.map((p) => (
            <Chip
              key={p}
              selected={settings.heroPosition === p}
              onClick={() => settings.set('heroPosition', p as Position)}
              title={POSITION_NAMES[p]}
            >
              {POSITION_LABELS[p]}
            </Chip>
          ))}
        </div>
      </Field>

      <Field
        label="Where the hand starts"
        note="Starting later hands you a spot. Your preflop is played by a solid reference player and hands that would not have got there are redealt, so the flop is one a good player actually reaches."
      >
        <div className="flex flex-wrap gap-1.5">
          {(['preflop', 'flop', 'turn', 'river'] as StartStreet[]).map((st) => (
            <Chip key={st} selected={settings.startStreet === st} onClick={() => settings.set('startStreet', st)}>
              {START_STREET_LABELS[st]}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label="How deep" note={STACK_DEPTH_NOTES[settings.stackDepthBb] ?? ''}>
        <div className="flex flex-wrap items-center gap-1.5">
          {STACK_DEPTHS.map((d) => (
            <Chip key={d} selected={settings.stackDepthBb === d} onClick={() => settings.set('stackDepthBb', d)}>
              {d}bb
            </Chip>
          ))}
          <span className="w-condensed tnum ml-2 text-[11px] text-bone-faint">
            ${settings.stackDepthBb * settings.bb} at ${settings.sb}/${settings.bb}
          </span>
        </div>
      </Field>

      <Field label="Stakes and table">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex gap-1.5">
            {(
              [
                [1, 2],
                [1, 3],
                [2, 5],
              ] as const
            ).map(([sb, bb]) => (
              <Chip
                key={`${sb}-${bb}`}
                selected={settings.sb === sb && settings.bb === bb}
                onClick={() => settings.setStakes(sb, bb)}
              >
                ${sb}/${bb}
              </Chip>
            ))}
          </div>
          <div className="flex gap-1.5">
            {([9, 6] as const).map((n) => (
              <Chip key={n} selected={settings.seats === n} onClick={() => settings.set('seats', n)}>
                {n}-handed
              </Chip>
            ))}
          </div>
        </div>
      </Field>

      <Field
        label="Gear changes"
        note={
          settings.mode === 'playKnown'
            ? 'Still happen, and are shown to you as they do, since spotting them is part of the identifying you are skipping.'
            : 'Opponents tilt after losing a big pot and tighten up after winning one. Noticing is the hardest read there is.'
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {(['off', 'rare', 'normal', 'frequent'] as GearFrequency[]).map((g) => (
            <Chip key={g} selected={settings.gearFrequency === g} onClick={() => settings.set('gearFrequency', g)}>
              {g}
            </Chip>
          ))}
        </div>
      </Field>

      <div className="flex flex-col gap-3 border-t border-rail-soft pt-6">
        <p className="max-w-[72ch] text-[12px] text-bone-dim">{describe(settings, seatsFilled)}</p>
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={begin}
            className="rounded-[var(--radius-control)] border border-bone-faint bg-bone px-5 py-2.5 text-[15px] font-medium text-slate transition-colors hover:bg-white"
          >
            Deal in
          </button>
          {liveSession && handsPlayed > 0 ? (
            <Link
              href="/train"
              className="text-[12px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
            >
              Or carry on with the session you were playing, {handsPlayed} hands in
            </Link>
          ) : null}
          <Link
            href="/settings"
            className="w-condensed ml-auto text-[11px] text-bone-faint underline decoration-rail underline-offset-2 hover:text-bone-dim"
          >
            Change who is at the table
          </Link>
        </div>
      </div>
    </main>
  )
}

/** One sentence describing the session about to start. */
function describe(s: ReturnType<typeof useSettings.getState>, seatsFilled: number): string {
  const seat =
    s.heroPosition === 'rotate' ? 'from every seat in turn' : `from the ${POSITION_NAMES[s.heroPosition].toLowerCase()}`
  const street = s.startStreet === 'preflop' ? 'playing hands from the start' : `dropped onto ${s.startStreet}s`
  const who =
    s.mode === 'playKnown'
      ? 'against opponents whose types you can see'
      : 'against opponents you have to work out'
  const mix = ARCHETYPES.filter((a) => s.composition.archetypes[a] > 0)
    .map((a) => `${s.composition.archetypes[a]} ${ARCHETYPE_LABELS[a].toLowerCase()}`)
    .join(', ')
  return `${s.seats}-handed $${s.sb}/$${s.bb}, ${s.stackDepthBb} big blinds deep, ${seat}, ${street}, ${who}. The table is ${mix}${seatsFilled !== s.seats - 1 ? ', with the remaining seats filled by stations' : ''}.`
}

function Field({
  label,
  note,
  children,
}: {
  label: string
  note?: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <div>
        <h2 className="text-[15px] font-semibold text-bone">{label}</h2>
        {note ? <p className="mt-0.5 max-w-[74ch] text-[12px] text-bone-dim">{note}</p> : null}
      </div>
      {children}
    </section>
  )
}

function Chip({
  children,
  selected,
  onClick,
  title,
}: {
  children: React.ReactNode
  selected: boolean
  onClick: () => void
  title?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`rounded-[var(--radius-control)] border px-2.5 py-1 text-[12px] transition-colors ${
        selected ? 'border-amber bg-amber-dim/25 text-bone' : 'border-rail-soft text-bone-dim hover:border-rail'
      }`}
    >
      {children}
    </button>
  )
}
