'use client'

/**
 * Local storage for things that must outlive a page reload: the opponents you
 * have logged, and the results of sessions you have played.
 *
 * What is deliberately NOT persisted: live engine state. A half-played hand is
 * not worth resuming, and serialising the controller would couple the database
 * schema to the engine's internals. Sessions are recorded once they produce
 * results, which is what the progress page needs.
 */

import Dexie, { type Table } from 'dexie'
import type { Archetype } from '../bots/profile'
import type { RealPlayer } from '../bots/from-observations'
import type { ShiftAxis } from '../bots/modes'

/** One completed hand, flattened to what the progress view actually reads. */
export interface StoredHand {
  id?: number
  sessionId: string
  handNumber: number
  heroNet: number
  /** Value hero gave up on this hand, in big blinds, summed over decisions. */
  evLossBb: number
  decisions: number
  /** Range reads locked in on this hand, and their overlap scores. */
  rangeF1: number[]
  playedAt: number
}

/** A seat's hidden truth and the reads the user made on it. */
export interface StoredOpponent {
  id?: number
  sessionId: string
  seatIndex: number
  name: string
  /** What they actually were. */
  archetype: Archetype
  /** Notebook player id, when this seat was a real person you logged. */
  realPlayerId?: string
  /** Tags in order, as {hand, archetype, confidence}. */
  tags: { hand: number; archetype: Archetype; confidence: number }[]
  /** Gear changes that really happened. */
  transitions: { hand: number; to: string; trigger: string }[]
  /** Gear-change flags the user raised. */
  flags: { hand: number; axis: ShiftAxis }[]
}

export interface StoredSession {
  id: string
  startedAt: number
  endedAt: number
  sb: number
  bb: number
  seats: number
  hands: number
  heroNet: number
  decisions: number
  evLossBb: number
  rangeReads: number
  rangeF1Total: number
  /** Type-identification outcome per seat, denormalised for fast summaries. */
  typeIdCorrect: number
  typeIdTagged: number
  gearHits: number
  gearMisses: number
  gearFalsePositives: number
}

class TrainerDb extends Dexie {
  players!: Table<RealPlayer, string>
  sessions!: Table<StoredSession, string>
  hands!: Table<StoredHand, number>
  opponents!: Table<StoredOpponent, number>

  constructor() {
    super('poker-reads-trainer')
    this.version(1).stores({
      players: 'id, name, updatedAt',
      sessions: 'id, startedAt',
      hands: '++id, sessionId, playedAt',
      opponents: '++id, sessionId, [sessionId+seatIndex], realPlayerId',
    })
  }
}

let instance: TrainerDb | null = null

/** Null on the server, where IndexedDB does not exist. */
export function db(): TrainerDb | null {
  if (typeof window === 'undefined') return null
  if (!instance) instance = new TrainerDb()
  return instance
}

// --- Players -------------------------------------------------------------

export async function listPlayers(): Promise<RealPlayer[]> {
  const d = db()
  if (!d) return []
  return (await d.players.toArray()).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function getPlayer(id: string): Promise<RealPlayer | undefined> {
  return db()?.players.get(id)
}

export async function savePlayer(player: RealPlayer): Promise<void> {
  const d = db()
  if (!d) return
  await d.players.put({ ...player, updatedAt: Date.now() })
}

export async function deletePlayer(id: string): Promise<void> {
  await db()?.players.delete(id)
}

/** Export everything you have logged, so it is yours and not trapped here. */
export async function exportPlayers(): Promise<string> {
  const players = await listPlayers()
  return JSON.stringify({ schemaVersion: 1, exportedAt: Date.now(), players }, null, 2)
}

export interface ImportResult {
  added: number
  updated: number
  skipped: number
  errors: string[]
}

export async function importPlayers(json: string): Promise<ImportResult> {
  const d = db()
  const result: ImportResult = { added: 0, updated: 0, skipped: 0, errors: [] }
  if (!d) {
    result.errors.push('Storage is unavailable in this browser.')
    return result
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    result.errors.push('That is not valid JSON.')
    return result
  }
  const players = (parsed as { players?: unknown }).players
  if (!Array.isArray(players)) {
    result.errors.push('No players found. Expected a file with a "players" list.')
    return result
  }
  for (const raw of players) {
    const p = raw as RealPlayer
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string' || !p.observed) {
      result.skipped++
      result.errors.push('Skipped an entry with no id, name or observations.')
      continue
    }
    const existing = await d.players.get(p.id)
    await d.players.put({ ...p, schemaVersion: 1, updatedAt: Date.now() })
    if (existing) result.updated++
    else result.added++
  }
  return result
}

// --- Sessions ------------------------------------------------------------

export async function saveSession(session: StoredSession): Promise<void> {
  await db()?.sessions.put(session)
}

export async function saveOpponents(rows: StoredOpponent[]): Promise<void> {
  const d = db()
  if (!d || rows.length === 0) return
  await d.opponents.where('sessionId').equals(rows[0]!.sessionId).delete()
  await d.opponents.bulkAdd(rows)
}

export async function appendHand(hand: StoredHand): Promise<void> {
  await db()?.hands.add(hand)
}

export async function listSessions(): Promise<StoredSession[]> {
  const d = db()
  if (!d) return []
  return (await d.sessions.toArray()).sort((a, b) => b.startedAt - a.startedAt)
}

export async function opponentsForSession(sessionId: string): Promise<StoredOpponent[]> {
  const d = db()
  if (!d) return []
  return d.opponents.where('sessionId').equals(sessionId).toArray()
}

export async function handsForSession(sessionId: string): Promise<StoredHand[]> {
  const d = db()
  if (!d) return []
  return (await d.hands.where('sessionId').equals(sessionId).toArray()).sort(
    (a, b) => a.handNumber - b.handNumber,
  )
}

/** Lifetime totals across every session, for the progress page. */
export interface LifetimeTotals {
  sessions: number
  hands: number
  heroNet: number
  decisions: number
  evLossBb: number
  rangeReads: number
  rangeF1Total: number
  typeIdCorrect: number
  typeIdTagged: number
  gearHits: number
  gearMisses: number
  gearFalsePositives: number
}

export async function lifetimeTotals(): Promise<LifetimeTotals> {
  const sessions = await listSessions()
  const out: LifetimeTotals = {
    sessions: sessions.length,
    hands: 0,
    heroNet: 0,
    decisions: 0,
    evLossBb: 0,
    rangeReads: 0,
    rangeF1Total: 0,
    typeIdCorrect: 0,
    typeIdTagged: 0,
    gearHits: 0,
    gearMisses: 0,
    gearFalsePositives: 0,
  }
  for (const s of sessions) {
    out.hands += s.hands
    out.heroNet += s.heroNet
    out.decisions += s.decisions
    out.evLossBb += s.evLossBb
    out.rangeReads += s.rangeReads
    out.rangeF1Total += s.rangeF1Total
    out.typeIdCorrect += s.typeIdCorrect
    out.typeIdTagged += s.typeIdTagged
    out.gearHits += s.gearHits
    out.gearMisses += s.gearMisses
    out.gearFalsePositives += s.gearFalsePositives
  }
  return out
}

export async function clearHistory(): Promise<void> {
  const d = db()
  if (!d) return
  await Promise.all([d.sessions.clear(), d.hands.clear(), d.opponents.clear()])
}
