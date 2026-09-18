'use client'

import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import Link from 'next/link'
import { Table } from '../../components/table/Table'
import { ActionBar } from '../../components/action-bar/ActionBar'
import { RangePanel } from '../../components/range/RangePanel'
import { Dossier } from '../../components/dossier/Dossier'
import { ActionFeedback, RangeFeedback } from '../../components/feedback/Feedback'
import { HandHistory } from '../../components/history/HandHistory'
import { useGame } from '../../store/game-store'
import { useSettings, SPEED_DELAY, type Speed } from '../../store/settings-store'
import type { SeatObservation } from '../../components/table/Seat'
import { ARCHETYPE_BLURB, ARCHETYPE_LABELS, type Archetype } from '../../bots/profile'
import { MODE_LABELS as MODE_LABELS_BOTS, type Mode } from '../../bots/modes'
import type { SeatView } from '../../store/game-store'
import { signedMoney, money, signedBb } from '../../lib/format'
import { dequantiseRange } from '../../engine/range'
import { coachingFor, type Coaching } from '../../scoring/coaching'

type RailTab = 'read' | 'range' | 'hand'

export default function TrainPage() {
  const settings = useSettings()
  const game = useGame()
  const [tab, setTab] = useState<RailTab>('read')

  // Start a session only when there is not one already. The store outlives this
  // component, so keying off local state would wipe the session every time the
  // user looked at their progress and came back.
  useEffect(() => {
    if (!useGame.getState().session) {
      useGame.getState().startSession(useSettings.getState())
    }
  }, [])

  const observations = useObservations()
  const flaggedSeats = useMemo(
    () => new Set(game.shiftFlags.map((f) => f.seatIndex)),
    [game.shiftFlags],
  )

  if (!game.state || !game.session) {
    return (
      <main className="grid min-h-screen place-items-center">
        <p className="text-[13px] text-bone-dim">
          {game.error ? game.error : 'Dealing in.'}
        </p>
      </main>
    )
  }

  const state = game.state
  const bb = state.config.bb
  const heroSeat = game.session.heroSeat
  const heroCards = state.seats[heroSeat]?.holeCards ?? null
  const focusSeat = game.focusSeat
  const focusView = focusSeat !== null ? game.seatViews[focusSeat] : null
  const controller = game.controller
  const tracker = focusSeat !== null ? controller?.trackers.get(focusSeat) : undefined
  const handComplete = game.phase === 'handComplete'
  // In the play-known drill the types are given, so the identification panels have
  // nothing to do and the feedback can name the opponent's type out loud.
  const typesRevealed = settings.mode === 'playKnown'
  const coaching = typesRevealed ? coachingForFeedback(game, state) : null

  // Once the hand is over the true range can be shown behind the user's read.
  const truthRange =
    handComplete && tracker ? dequantiseRange(tracker.latest().weights) : undefined

  return (
    <main className="flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-rail-soft px-4 py-2.5">
        <Link href="/" className="text-[15px] font-semibold tracking-tight text-bone hover:text-white">
          Reads
        </Link>

        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <HeaderStat label="hand" value={String(game.session.handNumber)} />
          <HeaderStat
            label="you"
            value={signedMoney(game.stats.heroNet)}
            tone={game.stats.heroNet < 0 ? 'flag' : 'plain'}
          />
          <HeaderStat label="stack" value={money(state.seats[heroSeat]?.stack ?? 0)} />
          {game.stats.decisions > 0 ? (
            <HeaderStat
              label="avg given up"
              value={`${(game.stats.evLossBb / game.stats.decisions).toFixed(2)}bb`}
            />
          ) : null}
          {game.stats.rangeReads > 0 ? (
            <HeaderStat
              label="range reads"
              value={`${Math.round((game.stats.rangeF1 / game.stats.rangeReads) * 100)}%`}
            />
          ) : null}
        </div>

        <div className="ml-auto flex items-center gap-3">
          <SpeedControl />
          <label className="flex items-center gap-1.5 text-[11px] text-bone-dim">
            <input
              type="checkbox"
              checked={settings.stopAtEndOfHand}
              onChange={(e) => settings.set('stopAtEndOfHand', e.target.checked)}
              className="accent-amber"
            />
            Pause after each hand
          </label>
          <Link
            href="/notebook"
            className="w-condensed text-[11px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
          >
            Opponents
          </Link>
          <Link
            href="/stats"
            className="w-condensed text-[11px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
          >
            Progress
          </Link>
          <Link
            href="/settings"
            className="w-condensed text-[11px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
          >
            Settings
          </Link>
        </div>
      </header>

      <div className="flex flex-1 flex-col lg:flex-row">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-3">
            <Table
              state={state}
              seatViews={game.seatViews}
              heroSeat={heroSeat}
              fourColour={settings.fourColourDeck}
              tags={game.tags}
              revealTypes={typesRevealed}
              observations={observations}
              showObservations
              flaggedSeats={flaggedSeats}
              focusSeat={focusSeat}
              onFocusSeat={(s) => {
                game.setFocusSeat(s)
                setTab('read')
              }}
              revealAll={false}
            />
          </div>

          <div className="px-4">
            <AnimatePresence mode="wait">
              {game.feedback?.kind === 'action' && game.feedback.scored ? (
                <ActionFeedback
                  key={game.feedback.at}
                  scored={game.feedback.scored}
                  bb={bb}
                  coaching={coaching}
                  onDismiss={game.dismissFeedback}
                />
              ) : game.feedback?.kind === 'range' && game.feedback.accuracy ? (
                <RangeFeedback key={game.feedback.at} accuracy={game.feedback.accuracy} />
              ) : null}
            </AnimatePresence>
          </div>

          {game.phase === 'heroTurn' && game.legal ? (
            <ActionBar
              state={state}
              legal={game.legal}
              heroSeat={heroSeat}
              onAct={game.heroAct}
              disabled={false}
            />
          ) : handComplete ? (
            <div className="flex items-center gap-3 border-t border-rail-soft bg-slate-low/90 px-4 py-3">
              <button
                type="button"
                onClick={game.nextHand}
                className="rounded-[var(--radius-control)] border border-bone-faint bg-bone px-4 py-2.5 text-[15px] font-medium text-slate hover:bg-white"
              >
                Deal next hand
              </button>
              <span className="w-condensed text-[11px] text-bone-faint">or press space</span>
              <SpaceToDeal onDeal={game.nextHand} />
              <span className="ml-auto text-[12px] text-bone-dim">
                This hand: {signedBb(useGame.getState().session?.history.at(-1)?.heroNet ?? 0, bb)}
              </span>
            </div>
          ) : (
            <div className="border-t border-rail-soft bg-slate-low/60 px-4 py-3">
              <span className="text-[12px] text-bone-faint">
                {game.seatViews[state.actingSeat ?? 0]?.name ?? 'Someone'} is thinking.
              </span>
            </div>
          )}
        </section>

        <aside className="flex w-full shrink-0 flex-col border-t border-rail-soft lg:w-[340px] lg:border-t-0 lg:border-l">
          <nav className="flex border-b border-rail-soft">
            {(typesRevealed
              ? ([
                  ['read', 'Opponent'],
                  ['hand', 'Hand'],
                ] as const)
              : ([
                  ['read', 'Read'],
                  ['range', 'Range'],
                  ['hand', 'Hand'],
                ] as const)
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex-1 border-b-2 px-3 py-2 text-[12px] transition-colors ${
                  tab === key
                    ? 'border-amber text-bone'
                    : 'border-transparent text-bone-dim hover:text-bone'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex-1 overflow-y-auto p-3">
            {tab === 'read' && typesRevealed ? (
              focusSeat !== null && focusView?.archetype ? (
                <OpponentBriefing
                  name={focusView.name}
                  archetype={focusView.archetype}
                  gear={focusView.gear}
                  observation={observations[focusSeat] ?? null}
                />
              ) : (
                <KnownOpponentList
                  seatViews={game.seatViews}
                  heroSeat={heroSeat}
                  onPick={(s) => game.setFocusSeat(s)}
                />
              )
            ) : tab === 'read' ? (
              focusSeat !== null && focusView ? (
                <Dossier
                  seatIndex={focusSeat}
                  name={focusView.name}
                  tags={game.tags[focusSeat] ?? []}
                  observation={observations[focusSeat] ?? null}
                  showObservation
                  onTag={(a, c) => game.tagSeat(focusSeat, a, c)}
                  onFlagShift={(axis) => game.flagShift(focusSeat, axis)}
                  flaggedAxes={
                    new Set(
                      game.shiftFlags
                        .filter(
                          (f) =>
                            f.seatIndex === focusSeat &&
                            f.hand >= (game.session?.handNumber ?? 0) - 2,
                        )
                        .map((f) => f.axis),
                    )
                  }
                />
              ) : (
                <OpponentList
                  seatViews={game.seatViews}
                  heroSeat={heroSeat}
                  tags={game.tags}
                  observations={observations}
                  onPick={(s) => game.setFocusSeat(s)}
                />
              )
            ) : tab === 'range' && !typesRevealed ? (
              focusSeat !== null && focusView && tracker ? (
                <RangePanel
                  value={game.paintedRange}
                  onChange={game.setPaintedRange}
                  heroCards={heroCards}
                  board={state.board}
                  villainName={focusView.name}
                  onSubmit={game.submitRange}
                  submitted={game.rangeSubmitted}
                  truth={truthRange}
                  busy={game.scoring}
                  actionsTaken={Math.max(0, tracker.snapshots.length - 1)}
                />
              ) : (
                <p className="text-[12px] text-bone-dim">
                  Pick an opponent on the table, then give them a range.
                </p>
              )
            ) : (
              <HandHistory state={state} seatViews={game.seatViews} />
            )}
          </div>
        </aside>
      </div>
    </main>
  )
}

/** What you are up against, stated plainly, because working it out is not the drill. */
function OpponentBriefing({
  name,
  archetype,
  gear,
  observation,
}: {
  name: string
  archetype: Archetype
  gear: Mode | null
  observation: SeatObservation | null
}) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="text-[15px] font-semibold text-bone">{name}</h2>
        <p className="mt-0.5 text-[13px] text-amber">{ARCHETYPE_LABELS[archetype]}</p>
        {gear && gear !== 'steady' ? (
          <p className="mt-0.5 text-[12px] text-amber">
            Right now: {MODE_LABELS_BOTS[gear].toLowerCase()}
          </p>
        ) : null}
      </div>

      <p className="text-[12px] text-bone-dim">{ARCHETYPE_BLURB[archetype]}</p>

      <div>
        <div className="mb-1 text-[12px] font-medium text-bone">How to play them</div>
        <ul className="flex flex-col gap-1.5">
          {PLAYBOOK[archetype].map((line, i) => (
            <li key={i} className="text-[12px] text-bone-dim">
              {line}
            </li>
          ))}
        </ul>
      </div>

      {observation && observation.handsSeen >= 4 ? (
        <p className="w-condensed tnum border-t border-rail-soft pt-2 text-[11px] text-bone-faint">
          you have seen them play {observation.entered} of {observation.handsSeen} hands,
          raising {observation.raised}
        </p>
      ) : null}
    </div>
  )
}

/** The adjustments from section 8 of the session review, one type at a time. */
const PLAYBOOK: Readonly<Record<Archetype, string[]>> = {
  LP: [
    'Value bet relentlessly. Three streets with top pair, and bet the river.',
    'Never bluff. They do not fold, so a bluff is a donation.',
    'Isolate them before the flop with a wide range and a larger size than standard.',
    'Do not slow-play. There is nothing to disguise against someone who pays anyway.',
    'When they raise, fold. Rare aggression from a passive player is the most reliable signal at the table.',
  ],
  MANIAC: [
    'Widen what you call and 3-bet with. Their range is trash and yours does not have to be.',
    'Let them bet into you and call down lighter than feels comfortable.',
    'Value bet, do not bluff. Get big pairs and ace-king in against them happily.',
    'Expect a sawtooth graph. That is what a large edge at high variance looks like.',
  ],
  LAG: [
    'The one type to genuinely fold more against.',
    'Play them in position and 3-bet rather than call.',
    'Do not bluff-catch light on rivers; they size purposefully.',
    'Mostly, do not fight them while there is a station at the table.',
  ],
  TP: [
    'Attack their blinds and bet at them often. The money is in the pots they surrender.',
    'Fold the moment they show aggression. They have it. They always have it.',
    'Do not pay off the one big pot where they finally wake up.',
  ],
  TAG: [
    'Avoid. Do not build big pots without a hand.',
    'Do not try to run bluffs without a specific read.',
    'There is no reason to contest pots with a competent player while a station sits three seats over.',
  ],
}

/** Seat list for the play-known drill: types on show, nothing to deduce. */
function KnownOpponentList({
  seatViews,
  heroSeat,
  onPick,
}: {
  seatViews: readonly SeatView[]
  heroSeat: number
  onPick: (seat: number) => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12px] text-bone-dim">
        Everyone is labelled. Pick someone to see how to play against them.
      </p>
      <ul className="flex flex-col gap-1">
        {seatViews
          .filter((v) => v.seatIndex !== heroSeat && v.archetype)
          .map((v) => (
            <li key={v.seatIndex}>
              <button
                type="button"
                onClick={() => onPick(v.seatIndex)}
                className="flex w-full items-baseline gap-2 rounded-[var(--radius-control)] border border-rail-soft px-2 py-1.5 text-left transition-colors hover:border-rail"
              >
                <span className="w-condensed flex-1 truncate text-[12px] text-bone">{v.name}</span>
                <span className="w-condensed text-[11px] text-amber">
                  {ARCHETYPE_LABELS[v.archetype!]}
                </span>
                {v.gear && v.gear !== 'steady' ? (
                  <span className="w-condensed text-[10px] text-amber/70">
                    {MODE_LABELS_BOTS[v.gear].toLowerCase()}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
      </ul>
    </div>
  )
}

/** Build the coaching line for the decision hero just made. */
function coachingForFeedback(
  game: ReturnType<typeof useGame.getState>,
  state: ReturnType<typeof useGame.getState>['state'],
): Coaching | null {
  const scored = game.feedback?.scored
  if (!scored || !scored.chosen || !state || !game.session) return null
  // Coach against the biggest villain still in the pot: the one whose read matters.
  const seat = scored.villains[0]
  if (seat === undefined) return null
  const view = game.seatViews[seat]
  const sessionSeat = game.session.seats[seat]
  if (!view?.archetype || !sessionSeat) return null
  const lastVillainAction = [...state.history]
    .reverse()
    .find((h) => h.seat === seat && h.street === state.street)
  return coachingFor({
    archetype: view.archetype,
    mode: sessionSeat.modeState.mode,
    grade: scored.grade,
    villainName: view.name,
    chosen: scored.chosen.action,
    best: scored.best.action,
    street: state.street,
    villainWasAggressive:
      lastVillainAction?.action.type === 'bet' || lastVillainAction?.action.type === 'raise',
    equity: scored.chosen.equity,
  })
}

/**
 * Every opponent at a glance, so the panel is always something to act on rather
 * than a prompt to click elsewhere. Ordered by how much you have seen of them,
 * because that is where a read is most likely to be available.
 */
function OpponentList({
  seatViews,
  heroSeat,
  tags,
  observations,
  onPick,
}: {
  seatViews: readonly SeatViewLite[]
  heroSeat: number
  tags: Record<number, { archetype: string }[]>
  observations: Record<number, SeatObservation>
  onPick: (seat: number) => void
}) {
  const rows = seatViews
    .filter((v) => v.seatIndex !== heroSeat)
    .map((v) => ({ view: v, seen: observations[v.seatIndex]?.handsSeen ?? 0 }))
    .sort((a, b) => b.seen - a.seen)

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12px] text-bone-dim">
        Pick anyone to build a read. Watch how often they play, and what they do
        when they do.
      </p>
      <ul className="flex flex-col gap-1">
        {rows.map(({ view, seen }) => {
          const tag = tags[view.seatIndex]?.at(-1)
          const o = observations[view.seatIndex]
          return (
            <li key={view.seatIndex}>
              <button
                type="button"
                onClick={() => onPick(view.seatIndex)}
                className="flex w-full items-baseline gap-2 rounded-[var(--radius-control)] border border-rail-soft px-2 py-1.5 text-left transition-colors hover:border-rail"
              >
                <span className="w-condensed flex-1 truncate text-[12px] text-bone">
                  {view.name}
                </span>
                {o && seen >= 4 ? (
                  <span className="w-condensed tnum text-[11px] text-amber/85">
                    in {o.entered}/{seen}
                  </span>
                ) : (
                  <span className="w-condensed tnum text-[11px] text-bone-faint">{seen} hands</span>
                )}
                <span
                  className={`w-condensed w-8 text-right text-[11px] ${tag ? 'text-amber' : 'text-bone-faint'}`}
                >
                  {tag ? tag.archetype : 'untagged'}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

interface SeatViewLite {
  seatIndex: number
  name: string
}

function HeaderStat({
  label,
  value,
  tone = 'plain',
}: {
  label: string
  value: string
  tone?: 'plain' | 'flag'
}) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="w-condensed text-[10px] text-bone-faint">{label}</span>
      <span
        className={`tnum text-[13px] font-medium ${tone === 'flag' ? 'text-flag' : 'text-bone'}`}
      >
        {value}
      </span>
    </div>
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
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      e.preventDefault()
      onDeal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDeal])
  return null
}

/**
 * Counts the user could keep themselves: hands each opponent was dealt in, how
 * often they entered, how often they raised. The inference stays theirs; only the
 * tally is automated.
 */
function useObservations(): Record<number, SeatObservation> {
  const session = useGame((s) => s.session)
  const handNumber = useGame((s) => s.session?.handNumber ?? 0)
  const phase = useGame((s) => s.phase)

  return useMemo(() => {
    const out: Record<number, SeatObservation> = {}
    if (!session) return out
    for (const seat of session.seats) {
      if (session.isHero(seat.seatIndex)) continue
      out[seat.seatIndex] = { handsSeen: 0, entered: 0, raised: 0 }
    }
    for (const record of session.history) {
      for (const seat of record.finalState.seats) {
        const o = out[seat.seatIndex]
        if (!o || seat.status === 'out') continue
        o.handsSeen++
        let entered = false
        let raised = false
        for (const h of record.finalState.history) {
          if (h.seat !== seat.seatIndex || h.street !== 'preflop') continue
          if (h.action.type === 'call') entered = true
          if (h.action.type === 'raise' || h.action.type === 'bet') {
            entered = true
            raised = true
          }
        }
        if (entered) o.entered++
        if (raised) o.raised++
      }
    }
    return out
    // Recomputed once per hand, which is cheap next to re-running the hand.
  }, [session, handNumber, phase])
}
