'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useGame } from '../../store/game-store'
import { useSettings } from '../../store/settings-store'
import { scoreTypeId, summariseTypeId, type SeatTagHistory } from '../../scoring/type-id'
import { scoreGearShifts } from '../../scoring/gear-shift'
import { ARCHETYPE_LABELS, ARCHETYPE_SHORT, type Archetype } from '../../bots/profile'
import { MODE_LABELS } from '../../bots/modes'
import { signedMoney, percent } from '../../lib/format'
import { lifetimeTotals, type LifetimeTotals } from '../../db/schema'

export default function StatsPage() {
  const [lifetime, setLifetime] = useState<LifetimeTotals | null>(null)
  useEffect(() => {
    void lifetimeTotals().then(setLifetime)
  }, [])
  const session = useGame((s) => s.session)
  const tags = useGame((s) => s.tags)
  const shiftFlags = useGame((s) => s.shiftFlags)
  const stats = useGame((s) => s.stats)
  const bb = useSettings((s) => s.bb)

  const analysis = useMemo(() => {
    if (!session) return null
    const histories: SeatTagHistory[] = session.seats
      .filter((s) => !session.isHero(s.seatIndex))
      .map((s) => ({
        seatIndex: s.seatIndex,
        truth: s.profile.archetype,
        tags: tags[s.seatIndex] ?? [],
      }))
    const typeScores = histories.map((h) => scoreTypeId(h, session.handNumber))
    const gear = scoreGearShifts(
      session.seats
        .filter((s) => !session.isHero(s.seatIndex))
        .map((s) => ({ seatIndex: s.seatIndex, transitions: s.transitions })),
      shiftFlags,
    )
    return { typeScores, summary: summariseTypeId(typeScores), gear, histories }
  }, [session, tags, shiftFlags])

  if (!session || !analysis) {
    // No live session, which is the normal state after a reload. Lifetime totals
    // are stored, so there is still something worth showing.
    return (
      <main className="mx-auto flex max-w-[760px] flex-col gap-6 px-5 py-8">
        <header className="flex items-baseline justify-between">
          <h1 className="text-[20px] font-semibold text-bone">Progress</h1>
          <Link
            href="/train"
            className="text-[12px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
          >
            Go to the table
          </Link>
        </header>
        {lifetime && lifetime.hands > 0 ? (
          <LifetimeSection totals={lifetime} />
        ) : (
          <p className="text-[13px] text-bone-dim">
            Nothing recorded yet.{' '}
            <Link href="/train" className="underline decoration-rail underline-offset-2">
              Play some hands
            </Link>
            .
          </p>
        )}
      </main>
    )
  }

  const { typeScores, summary, gear } = analysis
  const avgLoss = stats.decisions > 0 ? stats.evLossBb / stats.decisions : 0
  const avgF1 = stats.rangeReads > 0 ? stats.rangeF1 / stats.rangeReads : 0
  const per100 = stats.hands > 0 ? (stats.heroNet / bb / stats.hands) * 100 : 0

  return (
    <main className="mx-auto flex max-w-[860px] flex-col gap-8 px-5 py-8">
      <header className="flex items-baseline justify-between">
        <h1 className="text-[20px] font-semibold text-bone">This session</h1>
        <Link
          href="/train"
          className="text-[12px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
        >
          Back to the table
        </Link>
      </header>

      <section className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
        <Figure label="Hands" value={String(stats.hands)} />
        <Figure
          label="Result"
          value={signedMoney(stats.heroNet)}
          note={stats.hands > 0 ? `${per100 >= 0 ? '+' : ''}${per100.toFixed(0)}bb per 100` : undefined}
          tone={stats.heroNet < 0 ? 'flag' : 'plain'}
        />
        <Figure
          label="Value given up"
          value={`${avgLoss.toFixed(2)}bb`}
          note={stats.decisions > 0 ? `across ${stats.decisions} decisions` : 'no decisions yet'}
          tone={avgLoss > 1 ? 'flag' : 'plain'}
        />
        <Figure
          label="Range reads"
          value={stats.rangeReads > 0 ? percent(avgF1) : '—'}
          note={stats.rangeReads > 0 ? `${stats.rangeReads} locked in` : 'none yet'}
        />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-bone">Did you read them right?</h2>
          <p className="mt-0.5 max-w-[68ch] text-[12px] text-bone-dim">
            Each opponent had a hidden type. Getting it right on hand 8 is worth far
            more than getting it right on hand 80, so the column that matters is how
            long it took your read to settle.
          </p>
        </div>

        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-bone-faint">
              <th className="w-condensed py-1.5 text-left font-medium">Opponent</th>
              <th className="w-condensed py-1.5 text-left font-medium">They were</th>
              <th className="w-condensed py-1.5 text-left font-medium">You said</th>
              <th className="w-condensed py-1.5 text-right font-medium">Settled on hand</th>
              <th className="w-condensed py-1.5 text-right font-medium">Changed mind</th>
            </tr>
          </thead>
          <tbody>
            {typeScores.map((t) => {
              const seat = session.seats[t.seatIndex]!
              return (
                <tr key={t.seatIndex} className="border-t border-rail-soft/60">
                  <td className="py-1.5 text-bone">{seat.profile.name}</td>
                  <td className="py-1.5 text-bone-dim">{ARCHETYPE_LABELS[seat.profile.archetype]}</td>
                  <td className={`py-1.5 ${t.finalTag ? (t.correct ? 'text-bone' : 'text-flag') : 'text-bone-faint'}`}>
                    {t.finalTag ? ARCHETYPE_LABELS[t.finalTag as Archetype] : 'never tagged'}
                  </td>
                  <td className="tnum py-1.5 text-right text-bone-dim">
                    {t.handsToStableCorrect ?? '—'}
                  </td>
                  <td className="tnum py-1.5 text-right text-bone-dim">{t.revisions}</td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {summary.commonestConfusion ? (
          <p className="max-w-[72ch] rounded-[var(--radius-plate)] border border-amber-dim/45 bg-amber-dim/10 p-2.5 text-[12px] text-bone">
            {summary.commonestConfusion}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-bone">Did you catch them changing gear?</h2>
          <p className="mt-0.5 max-w-[68ch] text-[12px] text-bone-dim">
            Opponents tilt after losing a big pot and tighten up after winning one.
            Flagging a seat when nothing happened counts against you: crying tilt
            every ten hands is not a read.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <Figure label="Caught" value={String(gear.hits)} />
          <Figure label="Missed" value={String(gear.misses)} />
          <Figure
            label="False alarms"
            value={String(gear.falsePositives)}
            tone={gear.falsePositives > gear.hits ? 'flag' : 'plain'}
          />
          <Figure
            label="Noticed after"
            value={gear.meanLatency === null ? '—' : `${gear.meanLatency.toFixed(1)} hands`}
          />
        </div>

        {gear.details.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {gear.details.slice(-8).map((d, i) => {
              const seat = session.seats[d.seatIndex]!
              return (
                <li key={i} className="w-condensed text-[11px] text-bone-dim">
                  <span className="tnum">hand {d.transition.hand}</span>: {seat.profile.name}{' '}
                  {MODE_LABELS[d.transition.to].toLowerCase()} after {d.transition.trigger}.{' '}
                  {d.caughtOnHand !== null ? (
                    <span className="text-amber">
                      you caught it {d.latency === 0 ? 'immediately' : `${d.latency} hands later`}
                    </span>
                  ) : (
                    <span className="text-bone-faint">you did not flag it</span>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-[12px] text-bone-faint">
            Nobody has changed gear yet. Give it more hands, or raise the frequency in settings.
          </p>
        )}
      </section>

      {lifetime && lifetime.sessions > 1 ? <LifetimeSection totals={lifetime} /> : null}

      <section className="flex flex-col gap-2">
        <h2 className="text-[15px] font-semibold text-bone">What they actually were</h2>
        <p className="max-w-[68ch] text-[12px] text-bone-dim">
          Revealed so you can go back and see what you missed. Starting a new session
          reshuffles the types.
        </p>
        <ul className="flex flex-wrap gap-x-5 gap-y-1">
          {session.seats
            .filter((s) => !session.isHero(s.seatIndex))
            .map((s) => (
              <li key={s.seatIndex} className="w-condensed text-[12px] text-bone-dim">
                {s.profile.name}{' '}
                <span className="text-amber">{ARCHETYPE_SHORT[s.profile.archetype]}</span>
                {s.modeState.mode !== 'steady' ? (
                  <span className="text-bone-faint"> now {MODE_LABELS[s.modeState.mode].toLowerCase()}</span>
                ) : null}
              </li>
            ))}
        </ul>
      </section>
    </main>
  )
}

/** Totals across every session, read from local storage. */
function LifetimeSection({ totals }: { totals: LifetimeTotals }) {
  const avgLoss = totals.decisions > 0 ? totals.evLossBb / totals.decisions : 0
  const avgF1 = totals.rangeReads > 0 ? totals.rangeF1Total / totals.rangeReads : 0
  const typeAcc = totals.typeIdTagged > 0 ? totals.typeIdCorrect / totals.typeIdTagged : 0
  const gearTotal = totals.gearHits + totals.gearMisses
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[15px] font-semibold text-bone">Everything so far</h2>
        <p className="mt-0.5 text-[12px] text-bone-dim">
          Across {totals.sessions} session{totals.sessions === 1 ? '' : 's'} and{' '}
          {totals.hands} hands.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
        <Figure
          label="Types read right"
          value={totals.typeIdTagged > 0 ? percent(typeAcc) : '—'}
          note={`${totals.typeIdCorrect} of ${totals.typeIdTagged} tagged`}
        />
        <Figure
          label="Range reads"
          value={totals.rangeReads > 0 ? percent(avgF1) : '—'}
          note={`${totals.rangeReads} locked in`}
        />
        <Figure
          label="Value given up"
          value={`${avgLoss.toFixed(2)}bb`}
          note={`over ${totals.decisions} decisions`}
          tone={avgLoss > 1 ? 'flag' : 'plain'}
        />
        <Figure
          label="Gear changes caught"
          value={gearTotal > 0 ? `${totals.gearHits}/${gearTotal}` : '—'}
          note={totals.gearFalsePositives > 0 ? `${totals.gearFalsePositives} false alarms` : undefined}
        />
      </div>
    </section>
  )
}

function Figure({
  label,
  value,
  note,
  tone = 'plain',
}: {
  label: string
  value: string
  note?: string
  tone?: 'plain' | 'flag'
}) {
  return (
    <div>
      <div className={`tnum text-[24px] font-semibold ${tone === 'flag' ? 'text-flag' : 'text-bone'}`}>
        {value}
      </div>
      <div className="text-[12px] text-bone-dim">{label}</div>
      {note ? <div className="w-condensed mt-0.5 text-[10px] text-bone-faint">{note}</div> : null}
    </div>
  )
}
