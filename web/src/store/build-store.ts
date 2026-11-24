'use client'

/**
 * Runtime state for the range builder. A thin driver over RangeBuildHand: it
 * steps bots on a timer, stops whenever a read is due, and grades the reads in
 * the worker once the hand is over.
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { makeProfile } from '../bots/jitter'
import { POPULATION_PRIOR } from '../bots/population'
import { ARCHETYPES, type Archetype, type Profile } from '../bots/profile'
import { dealTraits } from '../bots/traits'
import { makeRng } from '../engine/rng'
import { legalActions } from '../engine/state/hand'
import type { Action, HandState, LegalActions, Street } from '../engine/state/types'
import type { RangeWeights } from '../engine/range'
import { addHand, emptyHud, type HudStats } from '../game/hud'
import { RangeBuildHand, type ScoredCheckpoint } from '../game/range-build'
import { Session } from '../game/session'
import { equityWorker, loadFallback } from '../worker/client'
import type { SeatView } from './game-store'
import { SPEED_DELAY, useSettings } from './settings-store'

export type BuildPhase = 'idle' | 'acting' | 'reading' | 'heroTurn' | 'grading' | 'review'
export type Knowledge = 'blind' | 'scouted'

export interface BuildOptions {
  knowledge: Knowledge
  opponents: 1 | 2 | 3 | 4 | 5
}

interface StreetTotals {
  reads: number
  f1: number
  baselineF1: number
  held: number
}

const emptyTotals = (): Record<'preflop' | 'flop' | 'turn' | 'river', StreetTotals> => ({
  preflop: { reads: 0, f1: 0, baselineF1: 0, held: 0 },
  flop: { reads: 0, f1: 0, baselineF1: 0, held: 0 },
  turn: { reads: 0, f1: 0, baselineF1: 0, held: 0 },
  river: { reads: 0, f1: 0, baselineF1: 0, held: 0 },
})

interface BuildStore {
  options: BuildOptions
  session: Session | null
  hand: RangeBuildHand | null
  state: HandState | null
  phase: BuildPhase
  legal: LegalActions | null
  seatViews: SeatView[]
  /** Which opponent's grid is showing. */
  focusSeat: number | null
  /** Bumped whenever a draft or lock changes, so components re-render. */
  version: number
  review: ScoredCheckpoint[] | null
  huds: Record<number, HudStats>
  totals: ReturnType<typeof emptyTotals>
  hands: number
  error: string | null

  setOptions(o: Partial<BuildOptions>): void
  start(): void
  nextHand(): void
  setDraft(seat: number, r: RangeWeights): void
  lock(seat: number): void
  heroAct(action: Action): void
  setFocus(seat: number): void
  stop(): void
}

let timer: ReturnType<typeof setTimeout> | null = null
const clearTimer = () => {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

async function workerApi() {
  try {
    return equityWorker()
  } catch {
    return await loadFallback()
  }
}

/** Opponents drawn from the live pool in its usual proportions, each with their own tells. */
function dealOpponents(seed: number, count: number): Profile[] {
  const rng = makeRng(seed)
  const names = ['Sal', 'Dee', 'Rocco', 'Marge', 'Vinny', 'Ida', 'Chuck', 'Rosa', 'Hank', 'Bibi', 'Duke', 'Nadia']
  rng.shuffle(names)
  const out: Profile[] = []
  for (let i = 0; i < 5; i++) {
    let u = rng.next()
    let archetype: Archetype = 'LP'
    for (const a of ARCHETYPES) {
      u -= POPULATION_PRIOR[a]
      if (u <= 0) {
        archetype = a
        break
      }
    }
    const base = makeProfile(archetype, seed * 1013 + i * 7919 + 17, { name: names[i]!, id: `build-${i}` })
    out.push(i < count ? dealTraits(base, rng) : base)
  }
  return out
}

function seatViewsOf(session: Session): SeatView[] {
  return session.seats.map((s) => ({
    seatIndex: s.seatIndex,
    name: session.isHero(s.seatIndex) ? 'You' : s.profile.name,
    isHero: session.isHero(s.seatIndex),
    archetype: session.isHero(s.seatIndex) ? null : s.profile.archetype,
    gear: session.isHero(s.seatIndex) ? null : s.modeState.mode,
    profileId: session.isHero(s.seatIndex) ? null : s.profile.id,
  }))
}

export const useBuild = create<BuildStore>()(
  persist(
    (set, get) => ({
      options: { knowledge: 'blind', opponents: 3 },
      session: null,
      hand: null,
      state: null,
      phase: 'idle',
      legal: null,
      seatViews: [],
      focusSeat: null,
      version: 0,
      review: null,
      huds: {},
      totals: emptyTotals(),
      hands: 0,
      error: null,

      setOptions(o) {
        set({ options: { ...get().options, ...o } })
      },

      start() {
        clearTimer()
        const { options } = get()
        const settings = useSettings.getState()
        const seed = (Date.now() & 0x7fffffff) ^ 0x2b1d
        const session = new Session(
          {
            config: { seats: 6, sb: settings.sb, bb: settings.bb, minBuyIn: settings.bb * 20, maxBuyIn: settings.bb * 500 },
            heroSeat: 0,
            heroBuyIn: Math.round(settings.stackDepthBb * settings.bb),
            gearFrequency: settings.gearFrequency,
            seed,
            watchFoldedHands: true,
            heroPosition: 'rotate',
            dealtSeats: options.opponents + 1,
          },
          dealOpponents(seed, options.opponents),
        )
        set({
          session,
          hand: null,
          state: null,
          phase: 'idle',
          seatViews: seatViewsOf(session),
          review: null,
          huds: {},
          totals: emptyTotals(),
          hands: 0,
          error: null,
        })
        get().nextHand()
      },

      nextHand() {
        const { session } = get()
        if (!session) return
        clearTimer()
        try {
          const hand = new RangeBuildHand(session.startHand())
          const firstLive = hand.liveOpponents()[0] ?? null
          set({
            hand,
            state: hand.controller.state,
            seatViews: seatViewsOf(session),
            phase: 'acting',
            legal: null,
            review: null,
            focusSeat: firstLive,
            version: get().version + 1,
          })
          run()
        } catch (e) {
          set({ error: e instanceof Error ? e.message : String(e) })
        }
      },

      setDraft(seat, r) {
        const { hand } = get()
        if (!hand) return
        hand.setDraft(seat, r)
        set({ version: get().version + 1 })
      },

      lock(seat) {
        const { hand } = get()
        if (!hand?.open) return
        const closed = hand.lock(seat)
        if (!closed) {
          // Move to the next read still owed.
          const next = hand.open?.required.find((s) => !hand.open!.locked.has(s)) ?? seat
          set({ focusSeat: next, version: get().version + 1 })
          return
        }
        set({ version: get().version + 1 })
        run()
      },

      heroAct(action) {
        const { hand } = get()
        if (!hand || get().phase !== 'heroTurn') return
        try {
          hand.heroAct(action)
        } catch (e) {
          set({ error: e instanceof Error ? e.message : String(e) })
          return
        }
        set({ state: hand.controller.state, legal: null, phase: 'acting' })
        run()
      },

      setFocus(seat) {
        set({ focusSeat: seat })
      },

      stop() {
        clearTimer()
        set({ session: null, hand: null, state: null, phase: 'idle', review: null })
      },
    }),
    {
      name: 'poker-trainer-build',
      // Only the choices persist. A hand in progress is not worth restoring.
      partialize: (s) => ({ options: s.options }),
    },
  ),
)

/** Step the hand until a read is due, hero must act, or it ends. */
function run(): void {
  const { hand } = useBuild.getState()
  if (!hand) return
  clearTimer()
  const r = hand.step()
  const state = hand.controller.state
  if (r === 'reading') {
    const o = hand.open!
    const focus = useBuild.getState().focusSeat
    useBuild.setState({
      state,
      phase: 'reading',
      legal: null,
      focusSeat: focus !== null && o.required.includes(focus) ? focus : o.required[0]!,
      version: useBuild.getState().version + 1,
    })
    return
  }
  if (r === 'heroTurn') {
    useBuild.setState({ state, phase: 'heroTurn', legal: legalActions(state) })
    return
  }
  if (r === 'complete') {
    void finish()
    return
  }
  useBuild.setState({ state, phase: 'acting' })
  const delay = SPEED_DELAY[useSettings.getState().speed]
  timer = setTimeout(run, delay)
}

async function finish(): Promise<void> {
  const { hand, session } = useBuild.getState()
  if (!hand || !session) return
  useBuild.setState({ state: hand.controller.state, phase: 'grading', legal: null })
  const record = hand.controller.toRecord()
  session.finishHand(record)

  const huds = { ...useBuild.getState().huds }
  for (const s of record.finalState.seats) {
    if (s.isHero || s.status === 'out') continue
    huds[s.seatIndex] = addHand(structuredClone(huds[s.seatIndex] ?? emptyHud()), record.finalState, s.seatIndex, session.handNumber)
  }

  try {
    const api = await workerApi()
    const review = await hand.score(api)
    if (useBuild.getState().hand !== hand) return
    const totals = structuredClone(useBuild.getState().totals)
    for (const cp of review) {
      const key = cp.street as Extract<Street, 'preflop' | 'flop' | 'turn' | 'river'>
      const t = totals[key]
      if (!t) continue
      for (const r of cp.reads) {
        t.reads++
        t.f1 += r.accuracy.f1
        t.baselineF1 += r.baselineAccuracy.f1
        if (r.heldInRange) t.held++
      }
    }
    useBuild.setState({ phase: 'review', review, huds, totals, hands: useBuild.getState().hands + 1 })
  } catch (e) {
    useBuild.setState({ phase: 'review', review: [], huds, error: e instanceof Error ? e.message : String(e) })
  }
}
