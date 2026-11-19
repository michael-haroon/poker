'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CardBack, CardRow, PlayingCard } from '../../components/ui/PlayingCard'
import { RangeGrid } from '../../components/range/RangeGrid'
import { blockersFrom } from '../../engine/range'
import { money, percent, signedMoney } from '../../lib/format'
import {
  BET_FRACTIONS,
  DRAW_KINDS,
  DRAW_LABELS,
  betForFraction,
  gradeBet,
  gradeCall,
  judgeBet,
  judgeCall,
  maxCallableBet,
  nextSpot,
  PREFLOP_KIND_LABELS,
  SET_ON_FLOP,
  SHAPE_LABELS,
  type BetVerdict,
  type CallAnswer,
  type CallVerdict,
  type DrawKind,
  type DrillStreet,
  type Grade,
  type PostflopSpot,
  type PreflopSpot,
  type Side,
  type Spot,
  type StreetFilter,
} from '../../drills/odds'
import { sumTallies, useOdds, type TallyKey } from '../../store/odds-store'
import { useSettings } from '../../store/settings-store'

type Answer = { kind: 'call'; choice: CallAnswer } | { kind: 'bet'; amount: number }

const STREET_LABEL: Record<DrillStreet, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn' }
const FILTER_LABEL: Record<StreetFilter, string> = {
  preflop: 'Preflop all in',
  preflopRaise: 'Preflop raise',
  flop: 'Flop',
  turn: 'Turn',
}
const SIDE_LABEL: Record<Side, string> = { bet: 'Betting into a draw', call: 'Calling with a draw' }

/** Preflop all ins keep the `preflop` key they always had; calls with stacks behind are `raise`. */
const tallyKey = (s: Spot): TallyKey =>
  (s.type === 'preflop' ? `call|preflop|${s.allIn ? 'preflop' : 'raise'}` : `${s.side}|${s.street}|${s.draw}`) as TallyKey

/**
 * The price drill. One question per spot, asked from either side of the same
 * arithmetic: did your bet make their draw's call a mistake, and is your call a
 * mistake at the price you are being offered.
 */
export default function OddsPage() {
  const odds = useOdds()
  const [seed, setSeed] = useState<number | null>(null)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [custom, setCustom] = useState('')

  // The first seed comes from the clock, which the server cannot know, so deal
  // on the client after mount rather than render a spot the server disagrees with.
  useEffect(() => setSeed((Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0), [])

  const spot = useMemo<Spot | null>(
    () => (seed === null ? null : nextSpot(seed, { sides: odds.sides, streets: odds.streets, draws: odds.draws })),
    // Filters apply from the next deal, not to the spot on the table.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seed],
  )

  const deal = useCallback(() => {
    setSeed((s) => ((s ?? 1) * 1103515245 + 12345) >>> 0)
    setAnswer(null)
    setCustom('')
  }, [])

  const submit = useCallback(
    (a: Answer) => {
      if (!spot || answer) return
      setAnswer(a)
      let grade: Grade
      const realise = useSettings.getState().useRealisationFactor
      if (a.kind === 'call') grade = gradeCall(judgeCall(spot, { realise }), a.choice)
      else grade = gradeBet(judgeBet(spot as PostflopSpot, a.amount))
      useOdds.getState().record(tallyKey(spot), grade)
    },
    [spot, answer],
  )

  const betOptions = useMemo(() => (spot?.type === 'postflop' && spot.side === 'bet' ? betChoices(spot) : []), [spot])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (answer) {
        if (k === 'enter' || k === ' ' || k === 'n') {
          e.preventDefault()
          deal()
        }
        return
      }
      if (!spot) return
      if (spot.side === 'call') {
        if (k === 'c') submit({ kind: 'call', choice: 'call' })
        if (k === 'f') submit({ kind: 'call', choice: 'fold' })
      } else {
        if (k === 'x') submit({ kind: 'bet', amount: 0 })
        const opt = betOptions.find((o) => o.key === k)
        if (opt) submit({ kind: 'bet', amount: opt.amount })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answer, spot, betOptions, submit, deal])

  return (
    <main className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:gap-6 sm:px-5 sm:py-8">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <h1 className="text-[24px] leading-none font-semibold tracking-tight text-bone sm:text-[30px]">The price</h1>
          {/* On a phone the drill itself has to be on the first screen. */}
          <p className="mt-2 hidden max-w-[66ch] text-[13px] text-bone-dim sm:block">
            Bet enough that calling with a draw is a mistake. Call with a draw only when the price is right.
            One number decides both, and this is practice at seeing it without doing the sums.
          </p>
        </div>
        <nav className="flex items-center gap-4 text-[12px]">
          <Link
            href="/"
            className="-my-3.5 py-3.5 text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
          >
            Reads trainer
          </Link>
        </nav>
      </header>

      <Filters />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="flex min-w-0 flex-col gap-4">
          {spot ? (
            <>
              <SpotView spot={spot} revealed={answer !== null} />
              {answer ? (
                <FeedbackView spot={spot} answer={answer} onNext={deal} />
              ) : spot.side === 'call' ? (
                <CallActions spot={spot} onAnswer={(choice) => submit({ kind: 'call', choice })} />
              ) : (
                <BetActions
                  spot={spot as PostflopSpot}
                  options={betOptions}
                  custom={custom}
                  setCustom={setCustom}
                  onBet={(amount) => submit({ kind: 'bet', amount })}
                />
              )}
            </>
          ) : (
            <div className="table-well grid h-[340px] place-items-center rounded-[var(--radius-plate)]">
              <p className="text-[13px] text-bone-dim">Dealing.</p>
            </div>
          )}
        </section>

        <aside className="flex flex-col gap-6">
          <TallyView />
          <RulesOfThumb />
        </aside>
      </div>
    </main>
  )
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

function Filters() {
  const odds = useOdds()
  const [open, setOpen] = useState(false)
  const preflopOnlyBet = odds.sides.length === 1 && odds.sides[0] === 'bet'
  const summary = [
    odds.sides.length === 2 ? 'Both sides' : odds.sides[0] === 'bet' ? 'Betting' : 'Calling',
    odds.streets.map((st) => FILTER_LABEL[st]).join(', '),
    odds.draws.length === DRAW_KINDS.length ? 'all draws' : `${odds.draws.length} draws`,
  ].join(' · ')
  return (
    <div className="border-y border-rail-soft">
      {/* Phones get the filters folded away, so the spot is on the first screen. */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-3 text-left sm:hidden"
      >
        <span className="w-condensed truncate text-[12px] text-bone-dim">
          <span className="tracking-wide text-bone-faint uppercase">Filters</span> {summary}
        </span>
        <span aria-hidden className="text-[12px] text-bone-faint">
          {open ? 'Hide' : 'Change'}
        </span>
      </button>
      <div className={`${open ? 'flex' : 'hidden'} flex-wrap items-start gap-x-8 gap-y-3 pb-3 sm:flex sm:py-3`}>
      <FilterGroup label="Side">
        {(['bet', 'call'] as Side[]).map((s) => (
          <Chip key={s} selected={odds.sides.includes(s)} onClick={() => odds.toggle('sides', s)}>
            {SIDE_LABEL[s]}
          </Chip>
        ))}
      </FilterGroup>
      <FilterGroup label="Street">
        {(['preflop', 'preflopRaise', 'flop', 'turn'] as StreetFilter[]).map((st) => {
          const pre = st === 'preflop' || st === 'preflopRaise'
          return (
            <Chip
              key={st}
              selected={odds.streets.includes(st)}
              onClick={() => odds.toggle('streets', st)}
              title={
                st === 'preflop'
                  ? 'All-in calls: pure price. Calling side only.'
                  : st === 'preflopRaise'
                    ? 'Calls with stacks behind, judged with a rough adjustment for position and hand type. Calling side only.'
                    : undefined
              }
              muted={pre && preflopOnlyBet}
            >
              {FILTER_LABEL[st]}
            </Chip>
          )
        })}
      </FilterGroup>
      <FilterGroup label="Draws">
        {DRAW_KINDS.map((d) => (
          <Chip key={d} selected={odds.draws.includes(d)} onClick={() => odds.toggle('draws', d)}>
            {DRAW_LABELS[d]}
          </Chip>
        ))}
      </FilterGroup>
      <p className="w-condensed self-end text-[11px] text-bone-faint">Changes apply from the next hand.</p>
      </div>
    </div>
  )
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="w-condensed text-[11px] tracking-wide text-bone-faint uppercase">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

function Chip({
  children,
  selected,
  onClick,
  title,
  muted,
}: {
  children: React.ReactNode
  selected: boolean
  onClick: () => void
  title?: string
  muted?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={selected}
      className={`rounded-[var(--radius-control)] border px-2.5 py-1 text-[12px] transition-colors pointer-coarse:min-h-11 pointer-coarse:px-3 pointer-coarse:text-[13px] ${
        selected ? 'border-bone-faint bg-slate-high text-bone' : 'border-rail-soft text-bone-dim hover:border-rail'
      } ${muted ? 'opacity-50' : ''}`}
    >
      {children}
    </button>
  )
}

// ---------------------------------------------------------------------------
// The spot
// ---------------------------------------------------------------------------

function SpotView({ spot, revealed }: { spot: Spot; revealed: boolean }) {
  if (spot.type === 'preflop') return <PreflopView spot={spot} />
  const heroDraws = spot.side === 'call'
  const heroLabel = heroDraws ? spot.drawLabel : spot.madeLabel
  const villainLabel = heroDraws ? spot.madeLabel : spot.drawLabel
  return (
    <div className="table-well flex flex-col gap-4 rounded-[var(--radius-plate)] px-3 py-4 sm:gap-5 sm:px-6 sm:py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <span className="w-condensed text-[12px] font-semibold tracking-[0.12em] text-bone-dim uppercase">
          {STREET_LABEL[spot.street]} · {spot.side === 'bet' ? 'You are betting' : 'You are facing a bet'}
        </span>
        <span className="w-condensed tnum text-[12px] text-bone-dim">
          Pot <span className="text-bone">{money(spot.pot)}</span>
          <span className="mx-2 text-bone-faint">·</span>
          Behind <span className="text-bone">{money(spot.stack)}</span>
        </span>
      </div>

      <div className="flex flex-col items-center gap-2">
        <CardRow cards={spot.board} size="lg" gap="gap-1.5" />
        {spot.turnNote ? <p className="text-[12px] text-bone-dim">{spot.turnNote}</p> : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <HandBox who="You" cards={spot.hero} label={heroLabel} shown />
        <HandBox
          who="Them"
          cards={spot.villain}
          label={villainLabel}
          shown={revealed}
          note={revealed ? undefined : heroDraws ? 'You are sure you are behind to this.' : 'You are sure they are drawing.'}
        />
      </div>

      <p className="text-[14px] text-bone">{question(spot)}</p>
    </div>
  )
}

function question(s: PostflopSpot): string {
  if (s.side === 'call') {
    const allIn = s.facing >= s.stack
    return `They bet ${money(s.facing)}${allIn ? ', all in,' : ''} into ${money(s.pot)}. Call or fold?`
  }
  const deep = s.street === 'flop' && s.stack > s.pot * 1.5
  return `How much do you bet so their call is a mistake?${deep ? ' You can bet again on the turn.' : ''}`
}

function HandBox({
  who,
  cards,
  label,
  shown,
  note,
}: {
  who: string
  cards: readonly number[]
  label: string
  shown: boolean
  note?: string
}) {
  return (
    <div className="flex items-center gap-3 rounded-[var(--radius-plate)] border border-rail-soft/70 bg-slate-low/40 px-3 py-2.5">
      <span className="w-condensed w-9 text-[11px] tracking-wide text-bone-faint uppercase">{who}</span>
      {shown ? (
        <CardRow cards={[...cards].sort((a, b) => b - a)} size="md" animate={false} />
      ) : (
        <div className="flex gap-1">
          <CardBack />
          <CardBack />
        </div>
      )}
      <div className="flex min-w-0 flex-col">
        <span className="text-[13px] font-medium text-bone">{label}</span>
        {note ? <span className="text-[11px] text-bone-faint">{note}</span> : null}
      </div>
    </div>
  )
}

function PreflopView({ spot }: { spot: PreflopSpot }) {
  const blockers = useMemo(() => blockersFrom(spot.hero), [spot.hero])
  return (
    <div className="table-well flex flex-col gap-4 rounded-[var(--radius-plate)] px-3 py-4 sm:gap-5 sm:px-6 sm:py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <span className="w-condensed text-[12px] font-semibold tracking-[0.12em] text-bone-dim uppercase">
          Preflop · You are {PREFLOP_KIND_LABELS[spot.kind].toLowerCase()}
        </span>
        <span className="w-condensed tnum text-[12px] text-bone-dim">
          $1/$2 · Pot <span className="text-bone">{money(spot.pot)}</span>
          {spot.allIn ? null : (
            <>
              <span className="mx-2 text-bone-faint">·</span>
              Behind after calling <span className="text-bone">{money(spot.behind)}</span>
            </>
          )}
        </span>
      </div>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
        <div className="flex flex-col gap-4">
          <p className="text-[14px] text-bone">{spot.story}</p>
          <HandBox who="You" cards={spot.hero} label={spot.heroClass} shown />
          <p className="text-[13px] text-bone-dim">
            You put them on <span className="text-bone">{spot.rangeLabel}</span>
            {spot.rangeSpec ? <>: {spot.rangeSpec}</> : null}. It is shown{' '}
            <span className="md:hidden">below</span>
            <span className="hidden md:inline">on the right</span>.
          </p>
          <p className="text-[14px] text-bone">
            {spot.allIn
              ? `Calling costs ${money(spot.toCall)} more and there is no betting after it.`
              : `Calling costs ${money(spot.toCall)} more, and you will be ${spot.inPosition ? 'in position' : 'out of position'} after the flop.`}{' '}
            Call or fold?
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <span className="w-condensed text-[11px] tracking-wide text-bone-faint uppercase">Their range</span>
          <RangeGrid value={spot.villainRange} blockers={blockers} readOnly />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function CallActions({ spot, onAnswer }: { spot: Spot; onAnswer: (c: CallAnswer) => void }) {
  const toCall = spot.type === 'preflop' ? spot.toCall : spot.facing
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      <ActionButton onClick={() => onAnswer('fold')} hint="F" big>
        Fold
      </ActionButton>
      <ActionButton onClick={() => onAnswer('call')} hint="C" primary big>
        Call {money(toCall)}
      </ActionButton>
    </div>
  )
}

interface BetOption {
  key: string
  label: string
  amount: number
}

/** Pot fractions, with anything at or past the stack collapsed into one all in. */
function betChoices(s: PostflopSpot): BetOption[] {
  const out: BetOption[] = []
  let k = 1
  for (const { label, f } of BET_FRACTIONS) {
    const amount = betForFraction(s.pot, f)
    if (amount >= s.stack) break
    if (out.some((o) => o.amount === amount)) continue
    out.push({ key: String(k++), label, amount })
  }
  out.push({ key: 'a', label: 'All in', amount: s.stack })
  return out
}

function BetActions({
  spot,
  options,
  custom,
  setCustom,
  onBet,
}: {
  spot: PostflopSpot
  options: BetOption[]
  custom: string
  setCustom: (v: string) => void
  onBet: (amount: number) => void
}) {
  const customAmount = Math.round(Number(custom))
  const customOk = Number.isFinite(customAmount) && customAmount > 0
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
        <ActionButton onClick={() => onBet(0)} hint="X">
          Check
        </ActionButton>
        {options.map((o) => (
          <ActionButton key={o.key} onClick={() => onBet(o.amount)} hint={o.key.toUpperCase()}>
            <span className="text-bone-dim">{o.label}</span> {money(o.amount)}
          </ActionButton>
        ))}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (customOk) onBet(Math.min(customAmount, spot.stack))
        }}
      >
        <label className="w-condensed text-[12px] text-bone-dim" htmlFor="custom-bet">
          Or bet
        </label>
        <div className="flex min-h-11 items-center rounded-[var(--radius-control)] border border-rail-soft bg-slate-low px-2 focus-within:border-rail sm:min-h-0">
          <span className="text-[13px] text-bone-faint">$</span>
          {/* 16px on phones: iOS zooms the whole page into any smaller input. */}
          <input
            id="custom-bet"
            inputMode="numeric"
            enterKeyHint="go"
            value={custom}
            onChange={(e) => setCustom(e.target.value.replace(/[^\d]/g, ''))}
            className="tnum w-24 self-stretch bg-transparent px-1 py-1.5 text-[16px] text-bone outline-none sm:w-20 sm:text-[13px]"
            placeholder={String(Math.round(spot.pot / 2))}
          />
        </div>
        <button
          type="submit"
          disabled={!customOk}
          className="min-h-11 rounded-[var(--radius-control)] border border-rail px-4 py-1.5 text-[13px] text-bone transition-colors hover:border-bone-faint disabled:opacity-40 sm:min-h-0 sm:px-3"
        >
          Bet
        </button>
      </form>
    </div>
  )
}

function ActionButton({
  children,
  onClick,
  hint,
  primary,
  big,
}: {
  children: React.ReactNode
  onClick: () => void
  hint?: string
  primary?: boolean
  /** Taller on phones, for the two-button call or fold. */
  big?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`tnum flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] border px-4 py-2.5 text-[14px] font-medium transition-colors max-sm:px-2 sm:justify-start ${big ? 'max-sm:min-h-14 max-sm:text-[16px]' : ''} ${
        primary
          ? 'border-bone-faint bg-bone text-slate hover:bg-white'
          : 'border-rail bg-slate-high text-bone hover:border-bone-faint'
      }`}
    >
      <span>{children}</span>
      {hint ? (
        <kbd
          aria-hidden
          className={`w-condensed text-[10px] pointer-coarse:hidden ${primary ? 'text-slate/60' : 'text-bone-faint'}`}
        >
          {hint}
        </kbd>
      ) : null}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------

function FeedbackView({ spot, answer, onNext }: { spot: Spot; answer: Answer; onNext: () => void }) {
  const next = useRef<HTMLButtonElement>(null)
  // Focus for Enter on a keyboard, but never scroll: on a phone the button is
  // pinned to the bottom, and scrolling to it would push the verdict off screen.
  useEffect(() => next.current?.focus({ preventScroll: true }), [])
  return (
    <div className="flex flex-col gap-4 rounded-[var(--radius-plate)] border border-rail-soft px-4 pt-4 sm:px-5 sm:pb-4">
      {answer.kind === 'call' ? (
        <CallFeedback spot={spot} choice={answer.choice} />
      ) : (
        <BetFeedback spot={spot as PostflopSpot} amount={answer.amount} />
      )}
      <div className="sticky bottom-0 -mx-4 bg-slate px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:bg-transparent sm:p-0">
        <button
          ref={next}
          type="button"
          onClick={onNext}
          className="min-h-14 w-full rounded-[var(--radius-control)] border border-bone-faint bg-bone px-4 py-2 text-[16px] font-medium text-slate transition-colors hover:bg-white sm:min-h-11 sm:w-auto sm:text-[14px]"
        >
          Next hand <kbd className="w-condensed ml-1 text-[10px] text-slate/60 pointer-coarse:hidden">↵</kbd>
        </button>
      </div>
    </div>
  )
}

function Headline({ grade, children }: { grade: Grade; children: React.ReactNode }) {
  // Praise is silence: only a mistake gets colour.
  return (
    <h2 className={`text-[18px] font-semibold ${grade === 'wrong' ? 'text-flag' : 'text-bone'}`}>{children}</h2>
  )
}

function callHeadline(v: CallVerdict, choice: CallAnswer): string {
  if (v.best === 'either') return 'Borderline. Either answer is fine at this price.'
  if (v.best === choice) return choice === 'call' ? 'Right. Calling makes money here.' : 'Right. Folding saves money here.'
  return choice === 'call' ? 'This was a fold. Calling loses money at this price.' : 'This was a call. The price was good enough.'
}

function CallFeedback({ spot, choice }: { spot: Spot; choice: CallAnswer }) {
  const realise = useSettings((s) => s.useRealisationFactor)
  const v = judgeCall(spot, { realise })
  const grade = gradeCall(v, choice)
  const meterLabel =
    spot.type === 'postflop' ? 'Your chance' : v.realisation !== 1 ? 'Your equity, adjusted' : 'Your equity'
  if (spot.type === 'preflop' && !spot.allIn) {
    return (
      <>
        <Headline grade={grade}>{callHeadline(v, choice)}</Headline>
        <PriceMeter have={v.equity} need={v.required} haveLabel={meterLabel} />
        <PreflopRaiseLines spot={spot} v={v} />
      </>
    )
  }
  return (
    <>
      <Headline grade={grade}>{callHeadline(v, choice)}</Headline>
      <PriceMeter have={v.equity} need={v.required} haveLabel={meterLabel} />
      <ul className="flex flex-col gap-2 text-[13px] text-bone-dim">
        {spot.type === 'postflop' ? (
          <>
            <OutsLine spot={spot} whose="You" />
            <li>
              {cardsPhrase(spot, v.cards, v.allIn)}: you get there{' '}
              <b className="font-semibold text-bone">{percent(v.equity)}</b> of the time.
              {spot.street === 'flop' && v.cards === 1 ? (
                <> To the river it would be {percent(spot.math.eqTwo)}, but the turn bet is still to come, so this call only buys one card.</>
              ) : null}
            </li>
          </>
        ) : (
          <li>
            Against {spot.rangeLabel}, {spot.heroClass} wins{' '}
            <b className="font-semibold text-bone">{percent(v.equity)}</b> of the time.
          </li>
        )}
        <li>
          You pay {money(v.toCall)} to win {money(v.potWithBet)}, so you need to win{' '}
          <b className="font-semibold text-bone">{percent(v.required)}</b>.
        </li>
        <li>
          Calling is worth <b className="font-semibold text-bone">{signedMoney(v.ev)}</b> on the price alone.
        </li>
        {spot.type === 'postflop' && v.cards === 1 ? (
          <li>
            {Number.isFinite(v.maxCallable) ? (
              <>The most you could call here is about {money(v.maxCallable)}, or {percent(v.maxCallable / spot.pot)} of the pot.</>
            ) : (
              <>You are the favourite. Any bet is a call.</>
            )}
            {v.ev < 0 && Number.isFinite(v.impliedNeeded) ? (
              <> Calling only works if you win at least {money(v.impliedNeeded)} more on later streets when you hit.</>
            ) : null}
          </li>
        ) : null}
      </ul>
    </>
  )
}

/**
 * Feedback for a preflop call with stacks behind. The price is the same sum as
 * an all in, but the equity is discounted for the betting still to come, and
 * the feedback says so in as many words: it is an estimate, and the place to
 * disagree with a verdict.
 */
function PreflopRaiseLines({ spot, v }: { spot: PreflopSpot; v: CallVerdict }) {
  const where = spot.inPosition ? 'In position' : 'Out of position'
  const setNeed = spot.toCall * ((1 - SET_ON_FLOP) / SET_ON_FLOP)
  const deepEnough = spot.behind >= 15 * spot.toCall
  return (
    <ul className="flex flex-col gap-2 text-[13px] text-bone-dim">
      <li>
        Against {spot.rangeLabel}, {spot.heroClass} has{' '}
        <b className="font-semibold text-bone">{percent(v.rawEquity)}</b> if every hand went to showdown.
      </li>
      <li>
        {v.realisation === 1 ? (
          <>The position adjustment is off in settings, so this is judged on raw equity.</>
        ) : (
          <>
            {where} with {SHAPE_LABELS[spot.shape]}, you keep roughly {percent(v.realisation)} of that, about{' '}
            <b className="font-semibold text-bone">{percent(v.equity)}</b>.{' '}
            {v.realisation < 1
              ? 'When you miss you often fold before showdown, so you do not collect all of it.'
              : 'Acting last and making strong hands lets you collect a little more than your share.'}{' '}
            This is a rough estimate, so anything within {percent(v.close)} of the price counts as borderline.
          </>
        )}
      </li>
      <li>
        You pay {money(v.toCall)} to win {money(v.potWithBet)}, so you need{' '}
        <b className="font-semibold text-bone">{percent(v.required)}</b>. Calling is worth roughly{' '}
        <b className="font-semibold text-bone">{signedMoney(v.ev)}</b>.
      </li>
      {spot.shape === 'pair' ? (
        <li>
          Set-mining, not counted above: you flop a set {percent(SET_ON_FLOP)} of the time, so calling{' '}
          {money(spot.toCall)} on sets alone needs about {money(setNeed)} back each time you hit. With{' '}
          {money(spot.behind)} behind,{' '}
          {deepEnough
            ? 'there is room for that against someone who pays off a set.'
            : 'that is thin. The usual guide is fifteen times the call behind, because you do not always get paid.'}
        </li>
      ) : null}
    </ul>
  )
}

function betHeadline(v: BetVerdict): string {
  switch (v.result) {
    case 'enough':
      return 'Enough. Calling loses them money.'
    case 'close':
      return 'Borderline. That is almost exactly their price.'
    case 'cannot':
      return v.bet > 0
        ? 'No bet makes this call a mistake. Getting money in was the best you could do.'
        : 'A free card to a draw nothing could price out.'
    case 'short':
      return v.bet === 0 ? 'A free card. Checking gives any draw the right price.' : 'Not enough. They have the right price to call.'
  }
}

function BetFeedback({ spot, amount }: { spot: PostflopSpot; amount: number }) {
  const v = judgeBet(spot, amount)
  const grade = gradeBet(v)
  const twoCardMin = spot.street === 'flop' && spot.math.eqTwo < 0.5 ? Math.floor(maxCallableBet(spot.math.eqTwo, spot.pot)) + 1 : null
  return (
    <>
      <Headline grade={grade}>{betHeadline(v)}</Headline>
      {v.bet > 0 ? <PriceMeter have={v.equity} need={v.required} haveLabel="Their chance" needLabel="Price you set" /> : null}
      <ul className="flex flex-col gap-2 text-[13px] text-bone-dim">
        <OutsLine spot={spot} whose="They" />
        <li>
          {cardsPhrase(spot, v.cards, v.allIn)}: they get there <b className="font-semibold text-bone">{percent(v.equity)}</b>{' '}
          of the time.
        </li>
        {v.bet > 0 ? (
          <li>
            Your {money(v.bet)} into {money(spot.pot)} asks them to win{' '}
            <b className="font-semibold text-bone">{percent(v.required)}</b>. Their call was worth{' '}
            <b className="font-semibold text-bone">{signedMoney(v.callerEv)}</b> to them.
          </li>
        ) : null}
        <li>
          {v.minBet === null ? (
            <>No bet up to all in does it. To the river they win {percent(spot.math.eqTwo)}.</>
          ) : v.minBet >= spot.stack ? (
            <>Only all in does it: {money(spot.stack)}.</>
          ) : (
            <>
              The smallest bet that makes their call a mistake is{' '}
              <b className="font-semibold text-bone">{money(v.minBet)}</b>, {percent(v.minBet / spot.pot)} of the pot.
            </>
          )}
        </li>
        {spot.street === 'flop' && !v.allIn && v.bet > 0 ? (
          <li>
            That prices one card, because you can bet again on the turn. All in they would see both
            cards ({percent(spot.math.eqTwo)}),{' '}
            {twoCardMin === null ? 'and no bet size covers that.' : `which takes more than ${money(twoCardMin)}.`}
          </li>
        ) : null}
        {spot.street === 'flop' && v.allIn && v.result === 'short' && v.minBet !== null && v.minBet < spot.stack ? (
          <li className="text-bone">
            All in was the problem. A {money(v.minBet)} bet charges them for one card. Putting it all in hands
            them the river for free.
          </li>
        ) : null}
      </ul>
    </>
  )
}

function cardsPhrase(s: PostflopSpot, cards: 1 | 2, allIn: boolean): string {
  if (cards === 2) return `All in on the flop, so ${s.side === 'call' ? 'you see' : 'they see'} the turn and the river`
  if (s.street === 'turn') return 'One card to come'
  return allIn ? 'One card to come' : 'Pricing the turn card'
}

function OutsLine({ spot, whose }: { spot: PostflopSpot; whose: 'You' | 'They' }) {
  const n = spot.math.outs.length
  return (
    <li className="flex flex-col gap-1.5">
      <span>
        {whose} had a {spot.drawLabel.charAt(0).toLowerCase() + spot.drawLabel.slice(1)}:{' '}
        <b className="font-semibold text-bone">{n} outs</b> of {spot.math.unseen} unseen cards.
      </span>
      <div className="flex flex-wrap gap-1">
        {spot.math.outs.map((c) => (
          <PlayingCard key={c} card={c} size="sm" />
        ))}
      </div>
    </li>
  )
}

/**
 * Equity against price on one 0-60% axis. A single quantity and its threshold,
 * so one fill and one tick; both values are written beside it and nothing
 * depends on colour to read.
 */
function PriceMeter({
  have,
  need,
  haveLabel,
  needLabel = 'You need',
}: {
  have: number
  need: number
  haveLabel: string
  needLabel?: string
}) {
  const max = Math.max(0.6, Math.min(1, Math.ceil(Math.max(have, need) * 10 + 1) / 10))
  const x = (v: number) => `${(Math.min(v, max) / max) * 100}%`
  return (
    <div className="flex flex-col gap-1.5" title={`${haveLabel} ${percent(have, 1)}, ${needLabel.toLowerCase()} ${percent(need, 1)}`}>
      <div className="flex justify-between text-[12px] text-bone-dim">
        <span>
          {haveLabel} <span className="tnum font-semibold text-bone">{percent(have, 1)}</span>
        </span>
        <span>
          {needLabel} <span className="tnum font-semibold text-bone">{percent(need, 1)}</span>
        </span>
      </div>
      <div className="relative h-3 rounded-[4px] bg-slate-low">
        <div className="absolute inset-y-0 left-0 rounded-[4px] bg-bone-dim" style={{ width: x(have) }} />
        <div className="absolute -top-1 -bottom-1 w-[2px] bg-bone" style={{ left: `calc(${x(need)} - 1px)` }} />
      </div>
      <div className="w-condensed flex justify-between text-[10px] text-bone-faint">
        <span>0%</span>
        <span>{percent(max)}</span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Side rail
// ---------------------------------------------------------------------------

function TallyView() {
  const odds = useOdds()
  const all = sumTallies(Object.values(odds.tallies))
  const cols: { side: Side; street: DrillStreet; label: string }[] = [
    { side: 'bet', street: 'flop', label: 'Bet flop' },
    { side: 'bet', street: 'turn', label: 'Bet turn' },
    { side: 'call', street: 'flop', label: 'Call flop' },
    { side: 'call', street: 'turn', label: 'Call turn' },
  ]
  const cell = (key: TallyKey) => {
    const t = odds.tallies[key]
    if (!t || t.n === 0) return <span className="text-bone-faint">·</span>
    const wrong = t.wrong
    return (
      <span title={`${t.right} right, ${t.close} borderline, ${t.wrong} wrong`}>
        <span className={wrong > 0 ? 'text-flag' : 'text-bone'}>{t.n - wrong}</span>
        <span className="text-bone-faint">/{t.n}</span>
      </span>
    )
  }
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold text-bone">How you are doing</h2>
        {all.n > 0 ? (
          <button
            type="button"
            onClick={() => odds.resetTallies()}
            className="w-condensed text-[11px] text-bone-faint underline decoration-rail underline-offset-2 hover:text-bone-dim"
          >
            Reset
          </button>
        ) : null}
      </div>
      {all.n === 0 ? (
        <p className="text-[12px] text-bone-dim">Nothing yet. Each cell will show right answers out of spots played.</p>
      ) : (
        <p className="text-[12px] text-bone-dim">
          <span className="tnum text-[20px] font-semibold text-bone">{percent((all.n - all.wrong) / all.n)}</span>{' '}
          right over {all.n} spot{all.n === 1 ? '' : 's'}{all.close ? `, ${all.close} of them borderline` : ''}.
        </p>
      )}
      <table className="w-condensed tnum w-full text-[12px]">
        <thead>
          <tr className="text-bone-faint">
            <th className="py-1 text-left font-normal" />
            {cols.map((c) => (
              <th key={c.label} className="py-1 text-right font-normal">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DRAW_KINDS.map((d) => (
            <tr key={d} className="border-t border-rail-soft">
              <td className="py-1.5 text-bone-dim">{DRAW_LABELS[d]}</td>
              {cols.map((c) => (
                <td key={c.label} className="py-1.5 text-right">
                  {cell(`${c.side}|${c.street}|${d}` as TallyKey)}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-t border-rail-soft">
            <td className="py-1.5 text-bone-dim">Preflop all in</td>
            <td colSpan={3} />
            <td className="py-1.5 text-right">{cell('call|preflop|preflop')}</td>
          </tr>
          <tr className="border-t border-rail-soft">
            <td className="py-1.5 text-bone-dim">Preflop raise</td>
            <td colSpan={3} />
            <td className="py-1.5 text-right">{cell('call|preflop|raise')}</td>
          </tr>
        </tbody>
      </table>
    </section>
  )
}

/**
 * The one table worth memorising. The biggest bet a draw can call and the
 * smallest bet that prices it out are the same number, so it is shown once.
 */
const THUMB: { draw: string; outs: number }[] = [
  { draw: 'Flush + open-ender', outs: 15 },
  { draw: 'Set, on the turn', outs: 10 },
  { draw: 'Flush draw', outs: 9 },
  { draw: 'Open-ended straight', outs: 8 },
  { draw: 'Set, on the flop', outs: 7 },
  { draw: 'Gutshot, two pair', outs: 4 },
]

function RulesOfThumb() {
  return (
    <section className="flex flex-col gap-2.5">
      <div>
        <h2 className="text-[15px] font-semibold text-bone">Where the line is</h2>
        <p className="mt-0.5 text-[12px] text-bone-dim">
          One card to come. Bet more than this and their call loses money. Face less than this and your call
          makes money. Same number, both sides.
        </p>
      </div>
      <table className="w-condensed tnum w-full text-[12px]">
        <thead>
          <tr className="text-bone-faint">
            <th className="py-1 text-left font-normal">Draw</th>
            <th className="py-1 text-right font-normal">Outs</th>
            <th className="py-1 text-right font-normal">Chance</th>
            <th className="py-1 text-right font-normal">Bet of pot</th>
          </tr>
        </thead>
        <tbody>
          {THUMB.map((t) => {
            const e = t.outs / 46
            return (
              <tr key={t.draw} className="border-t border-rail-soft">
                <td className="py-1.5 text-bone-dim">{t.draw}</td>
                <td className="py-1.5 text-right text-bone">{t.outs}</td>
                <td className="py-1.5 text-right text-bone-dim">{percent(e)}</td>
                <td className="py-1.5 text-right text-bone">{potShare(e / (1 - 2 * e))}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="text-[11px] text-bone-faint">
        On the flop with stacks behind, a bet buys them one card, so the same numbers hold. All in on the flop
        they see two cards, roughly doubling their chance, and a flush draw can call about a pot-and-a-quarter.
      </p>
    </section>
  )
}

/** "a third", "half", "1.1×": what a player actually thinks in. */
function potShare(f: number): string {
  if (f >= 0.95) return `${f.toFixed(1)}×`
  return percent(f)
}
