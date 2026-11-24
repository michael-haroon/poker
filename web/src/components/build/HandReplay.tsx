'use client'

import { useMemo } from 'react'
import { ARCHETYPE_LABELS, ARCHETYPES, type Profile } from '../../bots/profile'
import { traitsOf } from '../../bots/traits'
import { formatCards, type Card } from '../../engine/cards'
import { blockersFrom, collapseToClasses, normaliseToMax } from '../../engine/range'
import type { ScoredCheckpoint, ScoredRead } from '../../game/range-build'
import { percent } from '../../lib/format'
import { RangeGrid } from '../range/RangeGrid'

const STREET_LABEL: Record<string, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' }

/**
 * The reveal. Every opponent's real hand and real type, then each read you made
 * against the range they truly had at that moment, and against what assuming
 * nothing about them would have given you.
 */
export function HandReplay({
  checkpoints,
  opponents,
  heroCards,
  names,
}: {
  checkpoints: readonly ScoredCheckpoint[]
  /** Everyone dealt in this hand, with what they held. */
  opponents: readonly { seat: number; profile: Profile; cards: readonly Card[] | null }[]
  heroCards: readonly Card[] | null
  names: Record<number, string>
}) {
  const reads = checkpoints.flatMap((c) => c.reads)
  const avg = (f: (r: ScoredRead) => number) => (reads.length ? reads.reduce((s, r) => s + f(r), 0) / reads.length : 0)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        {opponents.map((o) => (
          <div key={o.seat} className="rounded-[var(--radius-control)] border border-rail-soft px-2 py-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] font-semibold text-bone">{names[o.seat]}</span>
              <span className="tnum text-[13px] text-bone">{o.cards ? formatCards(o.cards) : '—'}</span>
            </div>
            <div className="text-[11px] text-amber">{ARCHETYPE_LABELS[o.profile.archetype]}</div>
            {traitsOf(o.profile).map((t) => (
              <div key={t.id} className="text-[11px] text-bone-dim">
                {t.tell} <span className="text-bone-faint">{t.meaning}</span>
              </div>
            ))}
          </div>
        ))}
      </div>

      {reads.length === 0 ? (
        <p className="text-[12px] text-bone-dim">
          No reads this hand. Nobody acted before it was over, so there was nothing to put them on.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1 text-center">
            <Stat label="your reads" value={percent(avg((r) => r.accuracy.f1))} />
            <Stat label="assume nothing" value={percent(avg((r) => r.baselineAccuracy.f1))} />
            <Stat
              label="hand in range"
              value={`${reads.filter((r) => r.heldInRange).length}/${reads.length}`}
            />
          </div>
          <p className="text-[11px] text-bone-faint">
            Scores are overlap with their true range, 100% being exact. &ldquo;Assume nothing&rdquo; is the range an
            average player from this pool would have, given the same actions. Beat it, and your read of this player was
            worth making.
          </p>
          {checkpoints.map((cp) => (
            <CheckpointRow key={cp.id} cp={cp} names={names} heroCards={heroCards} />
          ))}
        </>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius-control)] border border-rail-soft px-1 py-1">
      <div className="tnum text-[15px] font-semibold text-bone">{value}</div>
      <div className="w-condensed text-[10px] text-bone-faint">{label}</div>
    </div>
  )
}

function CheckpointRow({
  cp,
  names,
  heroCards,
}: {
  cp: ScoredCheckpoint
  names: Record<number, string>
  heroCards: readonly Card[] | null
}) {
  const blockers = useMemo(() => blockersFrom(heroCards, cp.board), [heroCards, cp.board])
  return (
    <div className="flex flex-col gap-1">
      <div className="w-condensed text-[11px] text-bone-dim">
        {STREET_LABEL[cp.street] ?? cp.street}
        {cp.board.length ? ` ${formatCards(cp.board)}` : ''} ·{' '}
        {cp.trigger === 'heroTurn' ? 'your decision' : `after ${names[cp.reads[0]!.seat]} acted`}
      </div>
      {cp.reads.map((r) => (
        <ReadRow key={r.seat} read={r} name={names[r.seat] ?? `Seat ${r.seat}`} line={cp.lines[r.seat] ?? ''} blockers={blockers} />
      ))}
    </div>
  )
}

function ReadRow({
  read,
  name,
  line,
  blockers,
}: {
  read: ScoredRead
  name: string
  line: string
  blockers: Uint8Array
}) {
  const truth = useMemo(() => collapseToClasses(normaliseToMax(read.truth), blockers), [read.truth, blockers])
  const beat = read.accuracy.f1 - read.baselineAccuracy.f1
  const topType = read.posterior
    ? ARCHETYPES.map((a) => [a, read.posterior![a]] as const).sort((x, y) => y[1] - x[1])[0]
    : null
  return (
    <details className="rounded-[var(--radius-control)] border border-rail-soft">
      <summary className="flex cursor-pointer items-baseline gap-2 px-2 py-1.5 text-[12px]">
        <span className="font-semibold text-bone">{name}</span>
        <span className="tnum text-bone">{percent(read.accuracy.f1)}</span>
        <span className={`tnum text-[11px] ${beat >= 0 ? 'text-bone-dim' : 'text-flag'}`}>
          {beat >= 0 ? '+' : ''}
          {Math.round(beat * 100)} vs assume nothing
        </span>
        <span className="ml-auto text-[11px] text-bone-dim">
          {read.heldInRange === null ? '' : read.heldInRange ? 'hand in range' : 'hand missed'}
        </span>
      </summary>
      <div className="flex flex-col gap-1.5 px-2 pb-2">
        <p className="text-[11px] text-bone-dim">{line}</p>
        <RangeGrid value={read.painted} truth={truth} blockers={blockers} readOnly highlight={read.heldClass} />
        <p className="text-[11px] text-bone-dim">
          Fill is your read, the corner wedge is what they could really hold, and the ringed cell is what they had.{' '}
          {read.accuracy.direction}
          {read.accuracy.equityErrorPoints !== null && Math.abs(read.accuracy.equityErrorPoints) >= 1
            ? ` The misread moved your equity by ${read.accuracy.equityErrorPoints > 0 ? '+' : ''}${read.accuracy.equityErrorPoints.toFixed(1)} points.`
            : ''}
        </p>
        {read.accuracy.missedGroups.length > 0 ? (
          <p className="text-[11px] text-bone-dim">Missed: {read.accuracy.missedGroups.slice(0, 6).join(', ')}</p>
        ) : null}
        {read.accuracy.overIncludedGroups.length > 0 ? (
          <p className="text-[11px] text-bone-dim">Not there: {read.accuracy.overIncludedGroups.slice(0, 6).join(', ')}</p>
        ) : null}
        {topType ? (
          <p className="text-[11px] text-bone-faint">
            From this line alone the pool says {ARCHETYPE_LABELS[topType[0]].toLowerCase()} ({percent(topType[1])}).
          </p>
        ) : null}
      </div>
    </details>
  )
}
