'use client'

import { ARCHETYPE_BLURB, ARCHETYPE_LABELS, type Profile } from '../../bots/profile'
import { traitsOf } from '../../bots/traits'
import type { HudStats, Tally } from '../../game/hud'

const pct = (t: Tally) => (t.of === 0 ? '–' : `${Math.round((t.n / t.of) * 100)}%`)

/**
 * What you know about one opponent. Blind: only what you have watched them do.
 * Scouted: their type and their tells as well, stated plainly.
 */
export function OpponentNotes({
  profile,
  hud,
  scouted,
}: {
  profile: Profile
  hud: HudStats | null
  scouted: boolean
}) {
  const traits = traitsOf(profile)
  return (
    <div className="flex flex-col gap-2">
      {scouted ? (
        <div className="flex flex-col gap-1">
          <p className="text-[12px] text-amber">{ARCHETYPE_LABELS[profile.archetype]}</p>
          <p className="text-[11px] text-bone-dim">{ARCHETYPE_BLURB[profile.archetype]}</p>
          {traits.length > 0 ? (
            <ul className="flex flex-col gap-0.5">
              {traits.map((t) => (
                <li key={t.id} className="text-[11px] text-bone">
                  <span className="text-amber">•</span> {t.tell}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-bone-faint">No particular tell beyond their type.</p>
          )}
        </div>
      ) : null}

      <Hud hud={hud} />
    </div>
  )
}

function Hud({ hud }: { hud: HudStats | null }) {
  if (!hud || hud.handsSeen === 0) {
    return <p className="text-[11px] text-bone-faint">No hands seen yet. Everything you know comes from this one.</p>
  }
  const cells: [string, Tally, string][] = [
    ['VPIP', hud.vpip, 'plays a hand'],
    ['PFR', hud.pfr, 'raises preflop'],
    ['C-bet', hud.cbet, 'bets the flop after raising'],
    ['Fold to bet', hud.foldToBet, 'folds facing a bet'],
    ['Stab', hud.stab, 'bets when checked to'],
    ['Check-raise', hud.checkRaise, 'raises after checking'],
  ]
  return (
    <div className="flex flex-col gap-1.5">
      <div className="w-condensed text-[10px] text-bone-faint">over {hud.handsSeen} hands</div>
      <div className="grid grid-cols-3 gap-1">
        {cells.map(([label, t, title]) => (
          <div key={label} title={`${title}: ${t.n} of ${t.of}`} className="rounded-[var(--radius-control)] border border-rail-soft px-1.5 py-1">
            <div className="w-condensed text-[10px] text-bone-faint">{label}</div>
            <div className="tnum text-[13px] text-bone">
              {pct(t)} <span className="text-[10px] text-bone-faint">{t.of > 0 ? `${t.n}/${t.of}` : ''}</span>
            </div>
          </div>
        ))}
      </div>
      {hud.shown.length > 0 ? (
        <details className="text-[11px]">
          <summary className="cursor-pointer text-bone-dim">Hands they played ({hud.shown.length})</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {hud.shown.map((s) => (
              <li key={s.hand} className="text-bone-dim">
                <span className="tnum font-semibold text-bone">{s.cards}</span> · {s.line || 'no action'}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}
