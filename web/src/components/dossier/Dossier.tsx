'use client'

import { ARCHETYPES, ARCHETYPE_BLURB, ARCHETYPE_LABELS, ARCHETYPE_SHORT, type Archetype } from '../../bots/profile'
import { SHIFT_AXES, SHIFT_AXIS_LABELS } from '../../scoring/gear-shift'
import type { ShiftAxis } from '../../bots/modes'
import type { Tag } from '../../scoring/type-id'
import type { SeatObservation } from '../table/Seat'
import { percent } from '../../lib/format'

const CONFIDENCE = [
  { label: 'Guess', value: 0.4 },
  { label: 'Likely', value: 0.7 },
  { label: 'Sure', value: 0.95 },
] as const

/**
 * The read you are building on one opponent: what you have seen, what you think
 * they are, and whether they have changed gear. This is the app's actual subject
 * matter, so it gets the persistent panel rather than a modal.
 */
export function Dossier({
  seatIndex,
  name,
  tags,
  observation,
  showObservation,
  onTag,
  onFlagShift,
  flaggedAxes,
}: {
  seatIndex: number
  name: string
  tags: readonly Tag[]
  observation: SeatObservation | null
  showObservation: boolean
  onTag: (archetype: Archetype, confidence: number) => void
  onFlagShift: (axis: ShiftAxis) => void
  flaggedAxes: ReadonlySet<ShiftAxis>
}) {
  const current = tags.length > 0 ? tags[tags.length - 1]! : null

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold text-bone">{name}</h2>
        <span className="w-condensed text-[10px] text-bone-faint">seat {seatIndex + 1}</span>
      </div>

      {showObservation && observation ? (
        <ObservedCounts observation={observation} />
      ) : (
        <p className="text-[11px] text-bone-dim">
          Watch how often they enter a pot, and what they do once they are in.
        </p>
      )}

      <div>
        <div className="mb-1.5 text-[12px] font-medium text-bone">Your read</div>
        <div className="grid grid-cols-1 gap-1">
          {ARCHETYPES.map((a) => {
            const selected = current?.archetype === a
            return (
              <div key={a} className="flex items-stretch gap-1">
                <button
                  type="button"
                  onClick={() => onTag(a, current?.archetype === a ? current.confidence : 0.7)}
                  title={ARCHETYPE_BLURB[a]}
                  className={`flex flex-1 items-center gap-2 rounded-[var(--radius-control)] border px-2 py-1.5 text-left transition-colors ${
                    selected
                      ? 'border-amber bg-amber-dim/25'
                      : 'border-rail-soft hover:border-rail'
                  }`}
                >
                  <span
                    className={`w-condensed w-9 shrink-0 text-[11px] font-semibold ${selected ? 'text-amber' : 'text-bone-faint'}`}
                  >
                    {ARCHETYPE_SHORT[a]}
                  </span>
                  <span className={`text-[12px] ${selected ? 'text-bone' : 'text-bone-dim'}`}>
                    {ARCHETYPE_LABELS[a]}
                  </span>
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {current ? (
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-bone">How sure are you?</div>
          <div className="flex gap-1">
            {CONFIDENCE.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => onTag(current.archetype, c.value)}
                className={`flex-1 rounded-[var(--radius-control)] border px-2 py-1 text-[11px] transition-colors ${
                  Math.abs(current.confidence - c.value) < 0.01
                    ? 'border-amber bg-amber-dim/25 text-bone'
                    : 'border-rail-soft text-bone-dim hover:border-rail'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div>
        <div className="mb-1.5 text-[12px] font-medium text-bone">Changed gear?</div>
        <div className="grid grid-cols-2 gap-1">
          {SHIFT_AXES.map((axis) => (
            <button
              key={axis}
              type="button"
              onClick={() => onFlagShift(axis)}
              className={`rounded-[var(--radius-control)] border px-2 py-1 text-[11px] transition-colors ${
                flaggedAxes.has(axis)
                  ? 'border-amber bg-amber-dim/25 text-bone'
                  : 'border-rail-soft text-bone-dim hover:border-rail'
              }`}
            >
              {SHIFT_AXIS_LABELS[axis]}
            </button>
          ))}
        </div>
      </div>

      {tags.length > 1 ? (
        <div>
          <div className="mb-1 text-[12px] font-medium text-bone">How your read moved</div>
          <ul className="flex flex-col gap-0.5">
            {tags.slice(-5).map((t, i) => (
              <li key={i} className="w-condensed tnum text-[11px] text-bone-dim">
                hand {t.hand}: {ARCHETYPE_SHORT[t.archetype]} at {percent(t.confidence)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function ObservedCounts({ observation }: { observation: SeatObservation }) {
  const { handsSeen, entered, raised } = observation
  const vpip = handsSeen > 0 ? entered / handsSeen : 0
  const pfr = handsSeen > 0 ? raised / handsSeen : 0
  return (
    <div className="rounded-[var(--radius-plate)] border border-amber-dim/40 bg-amber-dim/10 p-2">
      <div className="mb-1.5 text-[11px] text-amber/90">What you have seen</div>
      <div className="flex gap-4">
        <Stat label="hands" value={String(handsSeen)} />
        <Stat label="played" value={handsSeen >= 4 ? percent(vpip) : '—'} />
        <Stat label="raised" value={handsSeen >= 4 ? percent(pfr) : '—'} />
      </div>
      {handsSeen >= 10 ? (
        <p className="mt-1.5 text-[11px] text-bone-dim">
          {vpip > 0.4 ? 'Loose' : vpip < 0.2 ? 'Tight' : 'Middling'} so far, and{' '}
          {pfr > vpip * 0.6 ? 'raising most hands they play' : 'mostly limping and calling'}.
        </p>
      ) : (
        <p className="mt-1.5 text-[11px] text-bone-faint">Too few hands to call it yet.</p>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="tnum text-[15px] font-semibold text-bone">{value}</div>
      <div className="w-condensed text-[10px] text-bone-faint">{label}</div>
    </div>
  )
}
