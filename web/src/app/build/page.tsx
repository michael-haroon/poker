'use client'

import { useEffect, useMemo } from 'react'
import Link from 'next/link'
import { Table } from '../../components/table/Table'
import { ActionBar } from '../../components/action-bar/ActionBar'
import { ReadPanel, type ReadTab } from '../../components/build/ReadPanel'
import { HandReplay } from '../../components/build/HandReplay'
import type { SeatObservation } from '../../components/table/Seat'
import { lineOf } from '../../game/hud'
import { useBuild, type BuildOptions, type Knowledge } from '../../store/build-store'
import { useSettings, SPEED_DELAY, type Speed } from '../../store/settings-store'
import { percent } from '../../lib/format'

const NO_TAGS = {}
const NO_FLAGS: ReadonlySet<number> = new Set()

export default function BuildPage() {
  const b = useBuild()
  const fourColour = useSettings((s) => s.fourColourDeck)

  // Leaving the page stops the timer; the hand is not worth keeping.
  useEffect(() => () => useBuild.getState().stop(), [])

  const observations = useMemo(() => {
    const out: Record<number, SeatObservation> = {}
    for (const [seat, h] of Object.entries(b.huds)) {
      out[Number(seat)] = { handsSeen: h.handsSeen, entered: h.vpip.n, raised: h.pfr.n }
    }
    return out
  }, [b.huds])

  if (!b.session || !b.state || !b.hand) {
    return <Setup options={b.options} onChange={b.setOptions} onStart={b.start} error={b.error} />
  }

  const { session, hand, state } = b
  const heroSeat = session.heroSeat
  const heroCards = state.seats[heroSeat]?.holeCards ?? null
  const scouted = b.options.knowledge === 'scouted'
  const finished = b.phase === 'review' || b.phase === 'grading'
  const open = hand.open
  const names: Record<number, string> = Object.fromEntries(b.seatViews.map((v) => [v.seatIndex, v.name]))

  const live = hand.liveOpponents()
  const tabSeats = [...new Set([...(open?.required ?? []), ...live])].sort((x, y) => x - y)
  const tabs: ReadTab[] = tabSeats.map((seat) => ({
    seat,
    name: names[seat] ?? `Seat ${seat}`,
    profile: session.profileFor(seat),
    required: !!open?.required.includes(seat),
    locked: !!open?.locked.has(seat),
    line: lineOf(state.history, seat),
  }))
  const focusSeat = b.focusSeat !== null && tabSeats.includes(b.focusSeat) ? b.focusSeat : (tabSeats[0] ?? null)
  const draft = focusSeat !== null ? (hand.drafts.get(focusSeat) ?? null) : null

  const totals = Object.values(b.totals).reduce(
    (acc, t) => ({ reads: acc.reads + t.reads, f1: acc.f1 + t.f1, base: acc.base + t.baselineF1 }),
    { reads: 0, f1: 0, base: 0 },
  )

  const opponentsThisHand = state.seats
    .filter((s) => !s.isHero && s.status !== 'out')
    .map((s) => ({ seat: s.seatIndex, profile: session.profileFor(s.seatIndex), cards: s.holeCards }))

  return (
    <main className="flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-rail-soft px-4 py-2.5">
        <Link href="/" className="text-[15px] font-semibold tracking-tight text-bone hover:text-white">
          Reads
        </Link>
        <span className="text-[13px] text-bone-dim">Range builder</span>
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <HeaderStat label="hand" value={String(session.handNumber)} />
          {totals.reads > 0 ? (
            <>
              <HeaderStat label="your reads" value={percent(totals.f1 / totals.reads)} />
              <HeaderStat label="assume nothing" value={percent(totals.base / totals.reads)} />
            </>
          ) : null}
          <HeaderStat label="mode" value={scouted ? 'scouted' : 'blind'} />
        </div>
        <div className="ml-auto flex items-center gap-3">
          <SpeedControl />
          <button
            type="button"
            onClick={b.stop}
            className="w-condensed text-[11px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
          >
            New table
          </button>
        </div>
      </header>

      <div className="flex flex-1 flex-col lg:flex-row">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-3">
            <Table
              state={state}
              seatViews={b.seatViews}
              heroSeat={heroSeat}
              fourColour={fourColour}
              tags={NO_TAGS}
              revealTypes={scouted}
              observations={observations}
              showObservations
              flaggedSeats={NO_FLAGS}
              focusSeat={finished ? null : focusSeat}
              onFocusSeat={(s) => b.setFocus(s)}
              revealAll={finished}
            />
          </div>

          {b.phase === 'heroTurn' && b.legal ? (
            <ActionBar state={state} legal={b.legal} heroSeat={heroSeat} onAct={b.heroAct} />
          ) : b.phase === 'reading' ? (
            <div className="border-t border-rail-soft bg-slate-low/60 px-4 py-3">
              <span className="text-[12px] text-amber">
                {open?.trigger === 'heroTurn'
                  ? 'Put each marked opponent on a range before you act.'
                  : `${names[open?.required[0] ?? -1] ?? 'They'} acted. Update your read.`}
              </span>
            </div>
          ) : b.phase === 'review' ? (
            <div className="flex items-center gap-3 border-t border-rail-soft bg-slate-low/90 px-4 py-3">
              <button
                type="button"
                onClick={b.nextHand}
                className="rounded-[var(--radius-control)] border border-bone-faint bg-bone px-4 py-2.5 text-[15px] font-medium text-slate hover:bg-white"
              >
                Deal next hand
              </button>
              <SpaceToDeal onDeal={b.nextHand} />
            </div>
          ) : (
            <div className="border-t border-rail-soft bg-slate-low/60 px-4 py-3">
              <span className="text-[12px] text-bone-faint">
                {b.phase === 'grading'
                  ? 'Checking your reads.'
                  : `${names[state.actingSeat ?? -1] ?? 'Someone'} is thinking.`}
              </span>
            </div>
          )}
          {b.error ? <p className="px-4 py-2 text-[12px] text-flag">{b.error}</p> : null}
        </section>

        <aside className="flex w-full shrink-0 flex-col border-t border-rail-soft lg:w-[380px] lg:border-t-0 lg:border-l">
          <div className="flex-1 overflow-y-auto p-3">
            {finished ? (
              b.review ? (
                <HandReplay checkpoints={b.review} opponents={opponentsThisHand} heroCards={heroCards} names={names} />
              ) : (
                <p className="text-[12px] text-bone-dim">Checking your reads.</p>
              )
            ) : (
              <ReadPanel
                tabs={tabs}
                focusSeat={focusSeat}
                onFocus={b.setFocus}
                value={draft}
                onChange={(r) => focusSeat !== null && b.setDraft(focusSeat, r)}
                onLock={() => focusSeat !== null && b.lock(focusSeat)}
                heroCards={heroCards}
                board={state.board}
                hud={focusSeat !== null ? (b.huds[focusSeat] ?? null) : null}
                scouted={scouted}
                reading={b.phase === 'reading'}
              />
            )}
          </div>
        </aside>
      </div>
    </main>
  )
}

function Setup({
  options,
  onChange,
  onStart,
  error,
}: {
  options: BuildOptions
  onChange: (o: Partial<BuildOptions>) => void
  onStart: () => void
  error: string | null
}) {
  const knowledge: { key: Knowledge; label: string; blurb: string }[] = [
    {
      key: 'blind',
      label: 'Blind',
      blurb: 'You are told nothing. Build a picture of each player from what they do and what they show down.',
    },
    {
      key: 'scouted',
      label: 'Scouted',
      blurb: 'You know each player’s type and tells. The drill is turning a tendency into a range.',
    },
  ]
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-5 px-5 py-10">
      <div>
        <Link href="/" className="text-[12px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone">
          Reads
        </Link>
        <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-bone">Range builder</h1>
        <p className="mt-1 text-[13px] text-bone-dim">
          Play hands to the river. Every time it is your turn, put each opponent who has acted on a range. If you fold,
          keep reading after every action. Their cards stay hidden until the hand is over, then each read is graded
          against what they could really hold.
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[12px] font-medium text-bone">What you know about them</legend>
        {knowledge.map((k) => (
          <label
            key={k.key}
            className={`flex cursor-pointer flex-col rounded-[var(--radius-control)] border px-3 py-2 ${
              options.knowledge === k.key ? 'border-amber' : 'border-rail-soft'
            }`}
          >
            <span className="flex items-center gap-2 text-[13px] text-bone">
              <input
                type="radio"
                name="knowledge"
                checked={options.knowledge === k.key}
                onChange={() => onChange({ knowledge: k.key })}
                className="accent-amber"
              />
              {k.label}
            </span>
            <span className="mt-0.5 text-[11px] text-bone-dim">{k.blurb}</span>
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-[12px] font-medium text-bone">Opponents</legend>
        <div className="flex gap-1.5">
          {([1, 2, 3, 4, 5] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onChange({ opponents: n })}
              className={`tnum flex-1 rounded-[var(--radius-control)] border py-1.5 text-[13px] ${
                options.opponents === n ? 'border-amber text-bone' : 'border-rail-soft text-bone-dim'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-bone-faint">
          Fewer opponents means fewer reads per decision. Start with one or two.
        </p>
      </fieldset>

      <button
        type="button"
        onClick={onStart}
        className="rounded-[var(--radius-control)] border border-bone-faint bg-bone px-4 py-2.5 text-[15px] font-medium text-slate hover:bg-white"
      >
        Deal
      </button>
      {error ? <p className="text-[12px] text-flag">{error}</p> : null}
    </main>
  )
}

function HeaderStat({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="tnum text-[14px] font-semibold text-bone">{value}</span>
      <span className="w-condensed text-[10px] text-bone-faint">{label}</span>
    </span>
  )
}

const SPEEDS: { key: Speed; label: string }[] = [
  { key: 'instant', label: 'Instant' },
  { key: 'fast', label: 'Fast' },
  { key: 'normal', label: 'Normal' },
  { key: 'slow', label: 'Slow' },
]

function SpeedControl() {
  const speed = useSettings((s) => s.speed)
  const set = useSettings((s) => s.set)
  return (
    <div className="flex items-center gap-1">
      {SPEEDS.map((s) => (
        <button
          key={s.key}
          type="button"
          onClick={() => set('speed', s.key)}
          title={`${SPEED_DELAY[s.key]}ms between actions`}
          className={`w-condensed rounded-[var(--radius-control)] px-1.5 py-0.5 text-[11px] transition-colors ${
            speed === s.key ? 'bg-slate-high text-bone' : 'text-bone-faint hover:text-bone-dim'
          }`}
        >
          {s.label}
        </button>
      ))}
    </div>
  )
}

function SpaceToDeal({ onDeal }: { onDeal: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON')) return
      e.preventDefault()
      onDeal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDeal])
  return null
}
