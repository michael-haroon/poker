'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import {
  confidenceFor,
  CONFIDENCE_NOTE,
  nearestArchetype,
  newRealPlayer,
  profileFromObservations,
  type RealPlayer,
} from '../../bots/from-observations'
import { ARCHETYPES, ARCHETYPE_LABELS, ARCHETYPE_SHORT, summariseProfile, type Archetype } from '../../bots/profile'
import { deletePlayer, exportPlayers, importPlayers, listPlayers, savePlayer } from '../../db/schema'
import { useGame } from '../../store/game-store'
import { useSettings } from '../../store/settings-store'
import { percent } from '../../lib/format'

/**
 * The notebook: real opponents you have played against, logged well enough to
 * seat them at the practice table.
 *
 * Only what you actually noticed goes in. Everything left blank is filled from
 * the archetype your notes most resemble, and the panel says which is which, so
 * you always know how much of the opponent is your observation and how much is
 * the app guessing.
 */
export default function NotebookPage() {
  const [players, setPlayers] = useState<RealPlayer[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const game = useGame()

  const reload = async () => {
    const list = await listPlayers()
    setPlayers(list)
    setLoading(false)
    return list
  }

  useEffect(() => {
    void reload()
  }, [])

  const selected = players.find((p) => p.id === selectedId) ?? null

  const create = async () => {
    const p = newRealPlayer('New opponent')
    await savePlayer(p)
    await reload()
    setSelectedId(p.id)
    setMessage(null)
  }

  const update = async (next: RealPlayer) => {
    setPlayers((prev) => prev.map((p) => (p.id === next.id ? next : p)))
    await savePlayer(next)
  }

  const remove = async (id: string) => {
    await deletePlayer(id)
    setSelectedId(null)
    await reload()
  }

  const doExport = async () => {
    const json = await exportPlayers()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `poker-opponents-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const doImport = async (file: File) => {
    const result = await importPlayers(await file.text())
    await reload()
    setMessage(
      result.errors.length > 0
        ? result.errors[0]!
        : `Added ${result.added}, updated ${result.updated}.`,
    )
  }

  const seatThem = (p: RealPlayer) => {
    const settings = useSettings.getState()
    useSettings.getState().set('composition', {
      ...settings.composition,
      kind: 'players',
      playerIds: [p.id],
    })
    game.startSession({ ...useSettings.getState(), composition: { ...settings.composition, kind: 'players', playerIds: [p.id] } }, players)
    setMessage(`${p.name} is at the table. Open the trainer to play them.`)
  }

  return (
    <main className="mx-auto flex max-w-[1000px] flex-col gap-6 px-5 py-8">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold text-bone">Opponents</h1>
          <p className="mt-0.5 max-w-[68ch] text-[12px] text-bone-dim">
            People you have actually played against. Log what you noticed, then
            practise against them between sessions.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={create}
            className="rounded-[var(--radius-control)] border border-bone-faint bg-bone px-3 py-1.5 text-[12px] font-medium text-slate hover:bg-white"
          >
            Add someone
          </button>
          <button type="button" onClick={doExport} className="text-[12px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone">
            Export
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="text-[12px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone"
          >
            Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void doImport(f)
              e.target.value = ''
            }}
          />
          <Link href="/train" className="text-[12px] text-bone-dim underline decoration-rail underline-offset-2 hover:text-bone">
            Back to the table
          </Link>
        </div>
      </header>

      {message ? (
        <p className="rounded-[var(--radius-plate)] border border-amber-dim/45 bg-amber-dim/10 px-3 py-2 text-[12px] text-bone">
          {message}
        </p>
      ) : null}

      <div className="flex flex-col gap-6 lg:flex-row">
        <div className="w-full shrink-0 lg:w-[240px]">
          {loading ? (
            <p className="text-[12px] text-bone-faint">Opening the notebook.</p>
          ) : players.length === 0 ? (
            <div className="rounded-[var(--radius-plate)] border border-rail-soft p-3">
              <p className="text-[12px] text-bone">Nobody logged yet.</p>
              <p className="mt-1 text-[11px] text-bone-dim">
                Add the loosest player from your last session first. That is the one
                worth practising against.
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-1">
              {players.map((p) => {
                const match = nearestArchetype(p.observed)
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className={`flex w-full items-baseline gap-2 rounded-[var(--radius-control)] border px-2.5 py-2 text-left transition-colors ${
                        selectedId === p.id ? 'border-amber bg-amber-dim/20' : 'border-rail-soft hover:border-rail'
                      }`}
                    >
                      <span className="flex-1 truncate text-[13px] text-bone">{p.name}</span>
                      <span className="w-condensed text-[10px] text-amber">
                        {ARCHETYPE_SHORT[p.archetypeGuess ?? match.archetype]}
                      </span>
                      <span className="w-condensed tnum text-[10px] text-bone-faint">
                        {p.handsObserved}h
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <div className="min-w-0 flex-1">
          {selected ? (
            <PlayerEditor
              key={selected.id}
              player={selected}
              onChange={update}
              onDelete={() => remove(selected.id)}
              onSeat={() => seatThem(selected)}
            />
          ) : (
            <p className="text-[12px] text-bone-dim">
              Pick someone on the left, or add a new one.
            </p>
          )}
        </div>
      </div>
    </main>
  )
}

function PlayerEditor({
  player,
  onChange,
  onDelete,
  onSeat,
}: {
  player: RealPlayer
  onChange: (p: RealPlayer) => void
  onDelete: () => void
  onSeat: () => void
}) {
  const derived = profileFromObservations(player)
  const summary = summariseProfile(derived.profile)
  const o = player.observed

  const setObserved = (patch: Partial<RealPlayer['observed']>) =>
    onChange({ ...player, observed: { ...o, ...patch } })

  const setPreflop = (patch: Partial<RealPlayer['observed']['preflop']>) =>
    setObserved({ preflop: { ...o.preflop, ...patch } })

  const setFlop = (patch: Partial<NonNullable<RealPlayer['observed']['postflop']['flop']>>) =>
    setObserved({ postflop: { ...o.postflop, flop: { ...o.postflop.flop, ...patch } } })

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-2">
          <input
            value={player.name}
            onChange={(e) => onChange({ ...player, name: e.target.value })}
            className="w-[220px] border-b border-rail-soft bg-transparent pb-1 text-[17px] font-semibold text-bone outline-none focus:border-amber"
            aria-label="Name"
          />
          <div className="flex gap-2">
            <TextField
              label="Where"
              value={player.venue ?? ''}
              onChange={(v) => onChange({ ...player, venue: v })}
              placeholder="room or home game"
            />
            <TextField
              label="Stakes"
              value={player.stakes ?? ''}
              onChange={(v) => onChange({ ...player, stakes: v })}
              placeholder="1/2"
            />
            <NumField
              label="Hands watched"
              value={player.handsObserved}
              onChange={(v) => onChange({ ...player, handsObserved: Math.max(0, Math.round(v)) })}
              step={10}
            />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onSeat}
            className="rounded-[var(--radius-control)] border border-bone-faint bg-bone px-3 py-1.5 text-[12px] font-medium text-slate hover:bg-white"
          >
            Seat them at the table
          </button>
          <button type="button" onClick={onDelete} className="text-[12px] text-flag hover:underline">
            Delete
          </button>
        </div>
      </div>

      <div className="rounded-[var(--radius-plate)] border border-amber-dim/45 bg-amber-dim/10 p-3">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
          <div>
            <div className="text-[13px] font-semibold text-bone">
              Plays most like {ARCHETYPE_LABELS[derived.match.archetype]}
            </div>
            <p className="mt-0.5 max-w-[60ch] text-[11px] text-bone-dim">
              {CONFIDENCE_NOTE[derived.confidence]}
            </p>
          </div>
          <div className="flex gap-5">
            <MiniStat label="plays" value={percent(summary.vpip)} />
            <MiniStat label="raises" value={percent(summary.pfr)} />
            <MiniStat label="folds flop" value={percent(summary.foldToCbet)} />
          </div>
        </div>
        {derived.fromObservation.length > 0 ? (
          <p className="mt-2 text-[11px] text-bone-dim">
            From your notes: {derived.fromObservation.join(', ')}.
          </p>
        ) : null}
      </div>

      <Group
        title="Before the flop"
        note="Leave anything blank that you did not track. Percentages of hands."
      >
        <PctField label="Plays this often" value={o.preflop.vpip} onChange={(v) => setPreflop({ vpip: v })} />
        <PctField label="Raises first in" value={o.preflop.pfr} onChange={(v) => setPreflop({ pfr: v })} />
        <PctField label="Limps" value={o.preflop.limp} onChange={(v) => setPreflop({ limp: v })} />
        <PctField label="3-bets" value={o.preflop.threeBet} onChange={(v) => setPreflop({ threeBet: v })} />
        <PctField
          label="Folds to a 3-bet"
          value={o.preflop.foldTo3Bet}
          onChange={(v) => setPreflop({ foldTo3Bet: v })}
        />
        <PctField
          label="Calls raises"
          value={o.preflop.coldCall}
          onChange={(v) => setPreflop({ coldCall: v })}
        />
      </Group>

      <Group title="After the flop" note="What they do once they are in a pot.">
        <PctField label="Bets the flop when they raised" value={o.postflop.flop?.cbet} onChange={(v) => setFlop({ cbet: v })} />
        <PctField
          label="Folds to a flop bet"
          value={o.postflop.flop?.foldToCbet}
          onChange={(v) => setFlop({ foldToCbet: v })}
        />
        <NumField
          label="Bets and raises per call"
          value={o.postflop.flop?.aggressionFactor ?? NaN}
          onChange={(v) => setFlop({ aggressionFactor: Number.isFinite(v) ? v : undefined })}
          step={0.1}
          placeholder="1.0"
        />
        <PctField
          label="Check-raises"
          value={o.postflop.flop?.checkRaise}
          onChange={(v) => setFlop({ checkRaise: v })}
        />
        <PctField
          label="Sees showdowns"
          value={o.showdown.wtsd}
          onChange={(v) => setObserved({ showdown: { ...o.showdown, wtsd: v } })}
        />
      </Group>

      <Group title="Sizing" note="The numbers they habitually use, in big blinds or as a share of the pot.">
        <NumField
          label="Opens to (bb)"
          value={o.sizing.openBb ?? NaN}
          onChange={(v) => setObserved({ sizing: { ...o.sizing, openBb: Number.isFinite(v) ? v : undefined } })}
          step={0.5}
          placeholder="3"
        />
        <NumField
          label="Isolates to (bb)"
          value={o.sizing.isoBb ?? NaN}
          onChange={(v) => setObserved({ sizing: { ...o.sizing, isoBb: Number.isFinite(v) ? v : undefined } })}
          step={1}
          placeholder="12"
        />
        <NumField
          label="Bets this share of the pot"
          value={o.sizing.cbetPot ?? NaN}
          onChange={(v) => setObserved({ sizing: { ...o.sizing, cbetPot: Number.isFinite(v) ? v : undefined } })}
          step={0.05}
          placeholder="0.5"
        />
      </Group>

      <Group title="Your call" note="Committing to a label is what the trainer scores your reads against.">
        <div className="col-span-full flex flex-wrap gap-1.5">
          {ARCHETYPES.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() =>
                onChange({ ...player, archetypeGuess: player.archetypeGuess === a ? undefined : a })
              }
              className={`rounded-[var(--radius-control)] border px-2.5 py-1 text-[12px] transition-colors ${
                player.archetypeGuess === a
                  ? 'border-amber bg-amber-dim/25 text-bone'
                  : 'border-rail-soft text-bone-dim hover:border-rail'
              }`}
            >
              {ARCHETYPE_LABELS[a]}
            </button>
          ))}
        </div>
        {!player.archetypeGuess ? (
          <p className="col-span-full text-[11px] text-bone-dim">
            Without a label they will still play like your notes, but your type reads
            on them will not be scored.
          </p>
        ) : null}
      </Group>

      <Group title="Notes and tells" note="Anything the numbers do not capture.">
        <textarea
          value={player.notes}
          onChange={(e) => onChange({ ...player, notes: e.target.value })}
          rows={4}
          placeholder="Sits out when losing. Announces raises. Never folds top pair."
          className="col-span-full rounded-[var(--radius-control)] border border-rail-soft bg-slate-low p-2 text-[12px] text-bone outline-none placeholder:text-bone-faint focus:border-amber"
        />
      </Group>
    </div>
  )
}

function Group({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2 border-t border-rail-soft/60 pt-4">
      <div>
        <h2 className="text-[14px] font-semibold text-bone">{title}</h2>
        {note ? <p className="mt-0.5 text-[11px] text-bone-dim">{note}</p> : null}
      </div>
      <div className="grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-3">{children}</div>
    </section>
  )
}

function PctField({
  label,
  value,
  onChange,
}: {
  label: string
  value: number | undefined
  onChange: (v: number | undefined) => void
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] text-bone-dim">{label}</span>
      <div className="flex items-center gap-1">
        <input
          type="number"
          min={0}
          max={100}
          step={1}
          value={value === undefined ? '' : Math.round(value * 100)}
          placeholder="—"
          onChange={(e) =>
            onChange(e.target.value === '' ? undefined : Math.min(1, Math.max(0, Number(e.target.value) / 100)))
          }
          className="tnum w-16 rounded-[var(--radius-control)] border border-rail-soft bg-slate-low px-2 py-1 text-[13px] text-bone outline-none placeholder:text-bone-faint focus:border-amber"
        />
        <span className="text-[11px] text-bone-faint">%</span>
      </div>
    </label>
  )
}

function NumField({
  label,
  value,
  onChange,
  step = 1,
  placeholder,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  step?: number
  placeholder?: string
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] text-bone-dim">{label}</span>
      <input
        type="number"
        step={step}
        value={Number.isFinite(value) ? value : ''}
        placeholder={placeholder ?? '—'}
        onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))}
        className="tnum w-20 rounded-[var(--radius-control)] border border-rail-soft bg-slate-low px-2 py-1 text-[13px] text-bone outline-none placeholder:text-bone-faint focus:border-amber"
      />
    </label>
  )
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] text-bone-dim">{label}</span>
      <input
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-[120px] rounded-[var(--radius-control)] border border-rail-soft bg-slate-low px-2 py-1 text-[13px] text-bone outline-none placeholder:text-bone-faint focus:border-amber"
      />
    </label>
  )
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="tnum text-[16px] font-semibold text-bone">{value}</div>
      <div className="w-condensed text-[10px] text-bone-faint">{label}</div>
    </div>
  )
}
