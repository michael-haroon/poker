'use client'

import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import type { ScoredDecision } from '../../scoring/action-ev'
import type { RangeAccuracy } from '../../scoring/range-accuracy'
import { GRADE_LABELS, type Grade } from '../../scoring/grades'
import { preciseMoney, signedBb, percent, combos as comboLabel } from '../../lib/format'
import type { Coaching } from '../../scoring/coaching'

/**
 * Feedback after a decision.
 *
 * A correct decision gets no colour, only a mark: praise is silence. Mistakes are
 * the one thing besides reads allowed to be coloured, so an error is visible from
 * across the room without the interface shouting the rest of the time.
 */
const GRADE_STYLE: Record<Grade, { text: string; border: string }> = {
  best: { text: 'text-bone', border: 'border-rail' },
  fine: { text: 'text-bone', border: 'border-rail' },
  inaccuracy: { text: 'text-bone-dim', border: 'border-rail' },
  mistake: { text: 'text-flag', border: 'border-flag-dim' },
  blunder: { text: 'text-flag', border: 'border-flag' },
}

export function ActionFeedback({
  scored,
  bb,
  coaching,
  onDismiss,
}: {
  scored: ScoredDecision
  bb: number
  /** The principle to adjust, shown only when the opponent's type is on the table. */
  coaching: Coaching | null
  onDismiss: () => void
}) {
  const [open, setOpen] = useState(false)
  const style = GRADE_STYLE[scored.grade]
  const chosen = scored.chosen
  const villainFolds = scored.best.foldEquity

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.18 }}
      className={`rounded-[var(--radius-plate)] border ${style.border} bg-slate-low px-3 py-2`}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className={`text-[13px] font-semibold ${style.text}`}>
          {scored.grade === 'best' ? 'Best play' : GRADE_LABELS[scored.grade]}
        </span>
        {chosen ? (
          <span className="text-[12px] text-bone-dim">
            {chosen.label}
            {scored.evLossDollars > 0.005 ? (
              <span className={style.text}>
                {' '}
                {signedBb(-scored.evLossDollars, bb)}
              </span>
            ) : null}
          </span>
        ) : null}
        {scored.evLossDollars > 0.005 ? (
          <span className="text-[12px] text-bone-dim">
            Best was {scored.best.label} at {preciseMoney(scored.best.ev)}
          </span>
        ) : null}
        {villainFolds !== null && villainFolds > 0.02 ? (
          <span className="w-condensed text-[11px] text-bone-faint">
            they fold {percent(villainFolds)} to that
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="w-condensed ml-auto text-[11px] text-bone-faint hover:text-bone"
        >
          {open ? 'Hide detail' : 'Show every option'}
        </button>
      </div>

      {coaching ? (
        <div className="mt-1.5 border-t border-rail-soft/60 pt-1.5">
          <span className="text-[12px] font-medium text-amber">{coaching.headline}</span>
          <p className="mt-0.5 max-w-[86ch] text-[11px] text-bone-dim">{coaching.detail}</p>
        </div>
      ) : null}

      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <table className="mt-2 w-full text-[12px]">
              <thead>
                <tr className="text-bone-faint">
                  <th className="w-condensed py-1 text-left font-medium">Option</th>
                  <th className="w-condensed py-1 text-right font-medium">Value</th>
                  <th className="w-condensed py-1 text-right font-medium">Your equity</th>
                  <th className="w-condensed py-1 text-right font-medium">They fold</th>
                </tr>
              </thead>
              <tbody>
                {scored.actions.map((a, i) => {
                  const isChosen = chosen === a
                  return (
                    <tr
                      key={i}
                      className={`border-t border-rail-soft/60 ${isChosen ? 'text-bone' : 'text-bone-dim'}`}
                    >
                      <td className="py-1">
                        {a.label}
                        {i === 0 ? <span className="ml-1.5 text-bone-faint">best</span> : null}
                        {isChosen ? <span className="ml-1.5 text-amber">yours</span> : null}
                      </td>
                      <td className="tnum py-1 text-right">{preciseMoney(a.ev)}</td>
                      <td className="tnum py-1 text-right">{a.equity === null ? '—' : percent(a.equity, 1)}</td>
                      <td className="tnum py-1 text-right">
                        {a.foldEquity === null ? '—' : percent(a.foldEquity)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {scored.notes.map((n, i) => (
              <p key={i} className="mt-1.5 text-[11px] text-bone-faint">
                {n}
              </p>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  )
}

export function RangeFeedback({ accuracy }: { accuracy: RangeAccuracy }) {
  const good = accuracy.f1 > 0.7
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-[var(--radius-plate)] border ${good ? 'border-rail' : 'border-flag-dim'} bg-slate-low px-3 py-2`}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[13px] font-semibold text-bone">
          {good ? 'Good read' : 'Read was off'}
        </span>
        <span className="tnum text-[12px] text-bone-dim">
          {percent(accuracy.f1, 0)} overlap
        </span>
        <span className="text-[12px] text-bone-dim">{accuracy.direction}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-bone-faint">
        <span className="tnum">
          you said {comboLabel(accuracy.userCombos)}, they had {comboLabel(accuracy.trueCombos)}
        </span>
        {accuracy.missedGroups.length > 0 ? <span>missing {accuracy.missedGroups[0]}</span> : null}
        {accuracy.overIncludedGroups.length > 0 ? (
          <span>they did not have {accuracy.overIncludedGroups[0]}</span>
        ) : null}
        {accuracy.equityErrorPoints !== null && Math.abs(accuracy.equityErrorPoints) > 1 ? (
          <span className="tnum">
            that read {accuracy.equityErrorPoints > 0 ? 'overrates' : 'underrates'} your hand by{' '}
            {Math.abs(accuracy.equityErrorPoints).toFixed(1)} points
          </span>
        ) : null}
      </div>
    </motion.div>
  )
}
