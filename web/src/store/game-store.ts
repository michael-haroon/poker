'use client'

/**
 * The trainer's runtime state.
 *
 * The authoritative hand state lives in the controller and is copied here after
 * each step, so React renders a plain snapshot and never reaches into the engine.
 * Bots are stepped one at a time on a timer, which is what makes the table read
 * like a table rather than a diff.
 */

import { create } from 'zustand'
import type { Card } from '../engine/cards'
import { legalActions } from '../engine/state/hand'
import type { Action, HandState, LegalActions } from '../engine/state/types'
import { HandController, Session, type HandRecord, type SessionConfig } from '../game/session'
import { makeLineup, makeProfile, type LineupSpec } from '../bots/jitter'
import { ARCHETYPES, type Archetype, type Profile } from '../bots/profile'
import type { Mode, ShiftAxis } from '../bots/modes'
import { emptyRange, expandToCombos, blockersFrom, type RangeWeights } from '../engine/range'
import type { ScoredDecision } from '../scoring/action-ev'
import type { RangeAccuracy } from '../scoring/range-accuracy'
import type { Tag } from '../scoring/type-id'
import type { ShiftFlag } from '../scoring/gear-shift'
import { equityWorker, loadFallback } from '../worker/client'
import { SPEED_DELAY, useSettings, type Settings } from './settings-store'
import { appendHand, saveOpponents, saveSession } from '../db/schema'
import { scoreGearShifts } from '../scoring/gear-shift'
import { scoreTypeId } from '../scoring/type-id'
import { profileFromObservations, type RealPlayer } from '../bots/from-observations'

export type Phase = 'idle' | 'botsActing' | 'heroTurn' | 'handComplete'

export interface Feedback {
  kind: 'action' | 'range'
  scored?: ScoredDecision
  accuracy?: RangeAccuracy
  chosenLabel?: string
  at: number
}

export interface SeatView {
  seatIndex: number
  name: string
  isHero: boolean
  /** The seat's true type. Only shown to the user in the play-known drill. */
  archetype: Archetype | null
  /** The gear they are currently in, also revealed only in the play-known drill. */
  gear: Mode | null
  profileId: string | null
}

function buildSeatViews(session: Session): SeatView[] {
  return session.seats.map((s) => ({
    seatIndex: s.seatIndex,
    name: session.isHero(s.seatIndex) ? 'You' : s.profile.name,
    isHero: session.isHero(s.seatIndex),
    archetype: session.isHero(s.seatIndex) ? null : s.profile.archetype,
    gear: session.isHero(s.seatIndex) ? null : s.modeState.mode,
    profileId: session.isHero(s.seatIndex) ? null : s.profile.id,
  }))
}

interface GameStore {
  session: Session | null
  controller: HandController | null
  state: HandState | null
  phase: Phase
  legal: LegalActions | null
  /** Precomputed while hero is thinking, so feedback is instant on click. */
  pendingScore: ScoredDecision | null
  scoring: boolean
  feedback: Feedback | null
  seatViews: SeatView[]
  /** Tags per seat, keyed by seat index. */
  tags: Record<number, Tag[]>
  shiftFlags: ShiftFlag[]
  /** The villain the range grid is currently aimed at. */
  focusSeat: number | null
  /** The user's painted range for the focused villain. */
  paintedRange: RangeWeights
  rangeSubmitted: boolean
  /** Cumulative session numbers for the header. */
  stats: {
    hands: number
    heroNet: number
    decisions: number
    evLossBb: number
    rangeReads: number
    rangeF1: number
  }
  error: string | null

  startSession(settings: Settings, players?: readonly RealPlayer[]): void
  nextHand(): void
  heroAct(action: Action): void
  submitRange(): void
  setPaintedRange(r: RangeWeights): void
  setFocusSeat(seat: number | null): void
  tagSeat(seat: number, archetype: Archetype, confidence: number, note?: string): void
  flagShift(seat: number, axis: ShiftAxis): void
  dismissFeedback(): void
  stop(): void
}

let stepTimer: ReturnType<typeof setTimeout> | null = null
let sessionId = ''
let sessionStartedAt = 0
let handEvLoss = 0
let handDecisions = 0
let handRangeF1: number[] = []

const clearTimer = () => {
  if (stepTimer !== null) {
    clearTimeout(stepTimer)
    stepTimer = null
  }
}

async function workerApi() {
  try {
    return equityWorker()
  } catch {
    return await loadFallback()
  }
}

export const useGame = create<GameStore>((set, get) => ({
  session: null,
  controller: null,
  state: null,
  phase: 'idle',
  legal: null,
  pendingScore: null,
  scoring: false,
  feedback: null,
  seatViews: [],
  tags: {},
  shiftFlags: [],
  focusSeat: null,
  paintedRange: emptyRange(),
  rangeSubmitted: false,
  stats: { hands: 0, heroNet: 0, decisions: 0, evLossBb: 0, rangeReads: 0, rangeF1: 0 },
  error: null,

  startSession(settings, players) {
    clearTimer()
    const specs: LineupSpec[] = ARCHETYPES.map((a) => ({
      archetype: a,
      count: settings.composition.archetypes[a] ?? 0,
    })).filter((s) => s.count > 0)

    const wanted = settings.seats - 1
    // Notebook opponents take their seats first, then archetypes fill the rest.
    const fromNotebook: Profile[] =
      settings.composition.kind === 'players' && players
        ? settings.composition.playerIds
            .map((id) => players.find((p) => p.id === id))
            .filter((p): p is RealPlayer => !!p)
            .map((p) => profileFromObservations(p).profile)
        : []
    let profiles: Profile[] = [...fromNotebook, ...makeLineup(specs, settings.seed)]
    // Fill or trim so every seat except hero's has an opponent.
    while (profiles.length < wanted) {
      profiles.push(makeProfile('LP', settings.seed + profiles.length * 977, { id: `fill-${profiles.length}` }))
    }
    profiles = profiles.slice(0, wanted).map((p) => ({
      ...p,
      // Keep each profile's own variation around the table's depth, so two seats
      // are still not identical, but the table plays at the depth you asked for.
      buyInBb: Math.max(20, Math.round(settings.stackDepthBb * (0.75 + 0.5 * ((p.avatarSeed % 100) / 100)))),
      topUpBelowBb: p.topUpBelowBb === null ? null : Math.round(settings.stackDepthBb * 0.6),
    }))

    const sessionConfig: SessionConfig = {
      config: {
        seats: settings.seats,
        sb: settings.sb,
        bb: settings.bb,
        straddle: settings.straddle ?? undefined,
        minBuyIn: settings.bb * 20,
        maxBuyIn: settings.bb * 500,
      },
      heroSeat: 0,
      heroBuyIn: Math.round(settings.stackDepthBb * settings.bb),
      gearFrequency: settings.gearFrequency,
      seed: settings.seed,
      watchFoldedHands: settings.watchFoldedHands,
      heroPosition: settings.heroPosition,
      startStreet: settings.startStreet,
    }
    const session = new Session(sessionConfig, profiles)
    sessionId = `s-${Date.now().toString(36)}`
    sessionStartedAt = Date.now()
    handEvLoss = 0
    handDecisions = 0
    handRangeF1 = []
    set({
      session,
      controller: null,
      state: null,
      phase: 'idle',
      seatViews: buildSeatViews(session),
      tags: {},
      shiftFlags: [],
      feedback: null,
      focusSeat: null,
      paintedRange: emptyRange(),
      rangeSubmitted: false,
      stats: { hands: 0, heroNet: 0, decisions: 0, evLossBb: 0, rangeReads: 0, rangeF1: 0 },
      error: null,
    })
    get().nextHand()
  },

  nextHand() {
    const { session } = get()
    if (!session) return
    clearTimer()
    try {
      const startStreet = useSettings.getState().startStreet
      let controller = session.startHand()
      if (startStreet !== 'preflop') {
        // Deal until hero actually arrives on that street with something to decide.
        // Discarded hands are never committed, so they leave no trace in the results.
        //
        // Measured hit rates are about 8% for a flop, 6% for a turn and 5% for a
        // river, since hero's reference player folds most hands before the flop. So
        // a spot costs roughly 15 deals, a few milliseconds, and the budget below is
        // far past the point where failing is a real possibility rather than a
        // signal that something is wrong with the table.
        let attempts = 0
        while (!controller.fastForwardTo(startStreet)) {
          if (++attempts > 600) {
            set({
              error: `Could not deal a ${startStreet} spot in 600 hands. Something is wrong with the table setup; try an earlier street.`,
            })
            return
          }
          controller = session.startHand()
        }
      }
      handEvLoss = 0
      handDecisions = 0
      handRangeF1 = []
      set({
        controller,
        // Rebuilt every hand: when hero drills one position the opponents move
        // around them, so a view cached at session start would name the wrong seats.
        seatViews: buildSeatViews(session),
        state: controller.state,
        phase: 'botsActing',
        legal: null,
        pendingScore: null,
        feedback: null,
        rangeSubmitted: false,
        paintedRange: emptyRange(),
        focusSeat: null,
      })
      step()
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
    }
  },

  heroAct(action) {
    const { controller, pendingScore, session } = get()
    if (!controller || !session || !controller.heroToAct) return
    const chosen = action
    try {
      controller.heroAct(action)
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
      return
    }
    // Feedback comes from the score computed while hero was thinking, so the
    // grade appears the instant they click rather than after a round trip.
    if (pendingScore) {
      const matched = matchChosen(pendingScore, chosen, session.config.config.bb)
      handEvLoss += matched.evLossBb
      handDecisions += 1
      const stats = get().stats
      set({
        feedback: { kind: 'action', scored: matched, chosenLabel: matched.chosen?.label, at: Date.now() },
        stats: {
          ...stats,
          decisions: stats.decisions + 1,
          evLossBb: stats.evLossBb + matched.evLossBb,
        },
      })
    }
    set({ state: controller.state, legal: null, pendingScore: null, phase: 'botsActing' })
    step()
  },

  submitRange() {
    const { controller, focusSeat, paintedRange, session } = get()
    if (!controller || focusSeat === null || !session) return
    const tracker = controller.trackers.get(focusSeat)
    if (!tracker) return
    const heroCards = controller.heroCards()
    const blockers = blockersFrom(heroCards, controller.state.board)
    set({ scoring: true })
    void (async () => {
      const api = await workerApi()
      const accuracy = await api.rangeAccuracy(paintedRange, tracker.weights, blockers, {
        heroCards: heroCards && heroCards.length === 2 ? [heroCards[0]!, heroCards[1]!] : undefined,
        board: [...controller.state.board],
      })
      const stats = get().stats
      handRangeF1.push(accuracy.f1)
      set({
        scoring: false,
        rangeSubmitted: true,
        feedback: { kind: 'range', accuracy, at: Date.now() },
        stats: {
          ...stats,
          rangeReads: stats.rangeReads + 1,
          rangeF1: stats.rangeF1 + accuracy.f1,
        },
      })
    })()
  },

  setPaintedRange(r) {
    set({ paintedRange: r })
  },

  setFocusSeat(seat) {
    set({ focusSeat: seat, rangeSubmitted: false })
  },

  tagSeat(seat, archetype, confidence, note) {
    const { tags, session } = get()
    if (!session) return
    const existing = tags[seat] ?? []
    set({
      tags: {
        ...tags,
        [seat]: [...existing, { hand: session.handNumber, archetype, confidence, note }],
      },
    })
  },

  flagShift(seat, axis) {
    const { shiftFlags, session } = get()
    if (!session) return
    set({ shiftFlags: [...shiftFlags, { seatIndex: seat, hand: session.handNumber, axis }] })
  },

  dismissFeedback() {
    set({ feedback: null })
  },

  stop() {
    clearTimer()
    set({ session: null, controller: null, state: null, phase: 'idle' })
  },
}))

/**
 * Advance the hand one bot action at a time, pausing between them at the speed
 * the user chose. When hero has a decision, precompute its score so the grade is
 * ready the moment they act.
 */
function step(): void {
  const { controller, session } = useGame.getState()
  if (!controller || !session) return

  if (controller.isComplete) {
    finishHand()
    return
  }

  if (controller.heroToAct) {
    useGame.setState({
      state: controller.state,
      phase: 'heroTurn',
      legal: legalActions(controller.state),
    })
    precomputeScore()
    return
  }

  const acted = controller.advanceOne()
  useGame.setState({ state: controller.state, phase: 'botsActing' })
  if (!acted) {
    step()
    return
  }
  const delay = SPEED_DELAY[useSettings.getState().speed]
  if (delay === 0) {
    step()
  } else {
    stepTimer = setTimeout(step, delay)
  }
}

function precomputeScore(): void {
  const { controller } = useGame.getState()
  if (!controller) return
  const villains = controller.villainModels()
  if (villains.length === 0) return
  const state = controller.state
  const settings = useSettings.getState()
  useGame.setState({ scoring: true })
  void (async () => {
    try {
      const api = await workerApi()
      const scored = await api.score(state, villains, null, {
        trials: 12_000,
        realisation: settings.useRealisationFactor ? undefined : { inPosition: 1, outOfPosition: 1 },
      })
      // Discard if hero has already acted or a new hand started.
      const current = useGame.getState().controller
      if (current !== controller || !controller.heroToAct) {
        useGame.setState({ scoring: false })
        return
      }
      useGame.setState({ pendingScore: scored, scoring: false })
    } catch (e) {
      useGame.setState({ scoring: false, error: e instanceof Error ? e.message : String(e) })
    }
  })()
}

function finishHand(): void {
  const { controller, session, stats } = useGame.getState()
  if (!controller || !session) return
  const record = controller.toRecord()
  session.finishHand(record)
  const nextStats = {
    ...stats,
    hands: stats.hands + 1,
    heroNet: stats.heroNet + record.heroNet,
  }
  useGame.setState({
    state: controller.state,
    phase: 'handComplete',
    legal: null,
    pendingScore: null,
    stats: nextStats,
  })
  void persist(nextStats)
  if (!useSettings.getState().stopAtEndOfHand) {
    stepTimer = setTimeout(() => useGame.getState().nextHand(), 1400)
  }
}

/**
 * Write the finished hand and the session so far to local storage. Fire and
 * forget: a storage hiccup must never interrupt play, so failures are swallowed
 * after being logged once.
 */
async function persist(stats: GameStore['stats']): Promise<void> {
  const { session, tags, shiftFlags } = useGame.getState()
  if (!session || !sessionId) return
  try {
    await appendHand({
      sessionId,
      handNumber: session.handsPlayed,
      heroNet: session.history.at(-1)?.heroNet ?? 0,
      evLossBb: handEvLoss,
      decisions: handDecisions,
      rangeF1: handRangeF1,
      playedAt: Date.now(),
    })

    const opponents = session.seats.filter((s) => !session.isHero(s.seatIndex))
    const typeScores = opponents.map((s) =>
      scoreTypeId(
        { seatIndex: s.seatIndex, truth: s.profile.archetype, tags: tags[s.seatIndex] ?? [] },
        session.handNumber,
      ),
    )
    const gear = scoreGearShifts(
      opponents.map((s) => ({ seatIndex: s.seatIndex, transitions: s.transitions })),
      shiftFlags,
    )

    await saveSession({
      id: sessionId,
      startedAt: sessionStartedAt,
      endedAt: Date.now(),
      sb: session.config.config.sb,
      bb: session.config.config.bb,
      seats: session.config.config.seats,
      hands: stats.hands,
      heroNet: stats.heroNet,
      decisions: stats.decisions,
      evLossBb: stats.evLossBb,
      rangeReads: stats.rangeReads,
      rangeF1Total: stats.rangeF1,
      typeIdCorrect: typeScores.filter((t) => t.correct).length,
      typeIdTagged: typeScores.filter((t) => t.finalTag !== null).length,
      gearHits: gear.hits,
      gearMisses: gear.misses,
      gearFalsePositives: gear.falsePositives,
    })

    await saveOpponents(
      opponents.map((s) => ({
        sessionId,
        seatIndex: s.seatIndex,
        name: s.profile.name,
        archetype: s.profile.archetype,
        realPlayerId: s.profile.realPlayerId,
        tags: (tags[s.seatIndex] ?? []).map((t) => ({
          hand: t.hand,
          archetype: t.archetype,
          confidence: t.confidence,
        })),
        transitions: s.transitions.map((t) => ({ hand: t.hand, to: t.to, trigger: t.trigger })),
        flags: shiftFlags
          .filter((f) => f.seatIndex === s.seatIndex)
          .map((f) => ({ hand: f.hand, axis: f.axis })),
      })),
    )
  } catch (e) {
    // Storage is a convenience here, not a dependency.
    console.warn('could not save progress', e)
  }
}

/** Re-grade a precomputed decision against the action hero actually took. */
function matchChosen(scored: ScoredDecision, chosen: Action, bb: number): ScoredDecision {
  const match =
    scored.actions.find((a) => a.action.type === chosen.type && a.action.to === chosen.to) ??
    scored.actions.find((a) => {
      if (chosen.type !== 'bet' && chosen.type !== 'raise') return false
      return a.action.type === 'bet' || a.action.type === 'raise'
        ? Math.abs((a.action.to ?? 0) - (chosen.to ?? 0)) <= Math.max(1, (chosen.to ?? 0) * 0.15)
        : false
    }) ??
    scored.actions.find(
      (a) =>
        (chosen.type === 'call' && a.action.type === 'check') ||
        (chosen.type === 'check' && a.action.type === 'call'),
    ) ??
    null
  if (!match) return scored
  const loss = Math.max(0, scored.best.ev - match.ev)
  return { ...scored, chosen: match, evLossDollars: loss, evLossBb: loss / bb }
}

export const heroCardsOf = (state: HandState | null, heroSeat = 0): readonly Card[] | null =>
  state?.seats[heroSeat]?.holeCards ? [...state.seats[heroSeat]!.holeCards!] : null
