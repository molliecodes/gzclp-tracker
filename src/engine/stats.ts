/**
 * History helpers: merging/sorting sessions, "previous" lookups, bests, the
 * coach's mood, exercise name frequency, and the Home screen's stat counts.
 *
 * Reference: `allSessions`/`prevSets`/`nextLetter` (229–231), `bestBefore`/
 * `newBests` (321–322), `moodNow` (323–330), `exNames` (401), and the
 * `vHome` stat tiles (378).
 *
 * Purity: nothing here reads the clock itself. `moodNow` and the stat
 * counts take `now` as an explicit parameter so tests are deterministic.
 */

import type { LoggedSet, MoodState, Program, Session, SessionLetter, Unit } from '../types'
import { formatWeight, shortName } from './format'
import { nextLetter } from './schemes'
import { convertWeight } from './units'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * All sessions, newest first. Reference: `allSessions` (229) concatenates
 * the live store with the (gitignored) Hevy history constant and sorts; in
 * this port there's a single `Session[]` table already (NOTES §1), so this
 * is just the sort — a copy, stable, descending by `startedAt`.
 *
 * Deliberately does NOT dedupe by id: idempotency (re-importing a CSV, or
 * re-syncing) is the storage layer's job (`StorageAdapter.putSession`
 * upserts, NOTES B1). A second place silently swallowing a duplicate id
 * would hide an upsert bug instead of surfacing it.
 */
export function allSessions(sessions: readonly Session[]): Session[] {
  return [...sessions].sort((a, b) => b.startedAt - a.startedAt)
}

/**
 * The most recent completed sets for `exerciseName` at workout `letter`, or
 * null if it's never been logged at that letter. Exact-string name match —
 * deliberately not fuzzy. Reference: `prevSets` (230).
 */
export function prevSets(
  sessions: readonly Session[],
  letter: SessionLetter,
  exerciseName: string,
): LoggedSet[] | null {
  for (const session of allSessions(sessions)) {
    if (session.letter !== letter) continue
    const ex = session.exercises.find((x) => x.name === exerciseName)
    if (ex !== undefined) return ex.sets
  }
  return null
}

/**
 * The heaviest set ever logged for `exerciseName` strictly before `ts`
 * (across every workout letter), or 0 if there's no such history. Reference:
 * `bestBefore` (321).
 *
 * NOT unit-converted: it `Math.max`s raw `set.weight` numbers across
 * whatever sessions match, regardless of each session's own `unit`. That's
 * fine for the common case (a lifter's history is entirely in one unit),
 * but if they've ever switched units, this will compare e.g. a 100 kg set
 * against a 150 lb set as if both were the same number. Flagged in the
 * report as a product decision (normalize via `convertWeight`, or declare
 * mixed-unit history out of scope) rather than decided here — the
 * consequence is user-visible in `moodNow`'s "fired" branch and in
 * `newBests`.
 */
export function bestBefore(
  sessions: readonly Session[],
  exerciseName: string,
  ts: number,
  /**
   * Unit to compare and report in. Each session's weights are converted from
   * its own recorded unit first, so a history containing both lb and kg
   * sessions — reachable by importing a kg export, or by switching units,
   * since history is never rewritten (NOTES §4) — compares on one scale
   * instead of ranking 100 kg below 150 lb.
   */
  unit: Unit,
): number {
  let max = 0
  for (const session of allSessions(sessions)) {
    if (session.startedAt >= ts) continue
    const ex = session.exercises.find((x) => x.name === exerciseName)
    if (ex === undefined) continue
    for (const set of ex.sets) {
      max = Math.max(max, convertWeight(set.weight, session.unit, unit))
    }
  }
  return max
}

export interface NewBest {
  name: string
  weight: number
}

/**
 * Exercises in `session` whose heaviest set beats everything logged for
 * that exact name before it — i.e. a new all-time best. A first-ever lift
 * of a brand-new exercise does NOT count (there's no `prev` to beat).
 * `sessions` may or may not already contain `session` itself; `bestBefore`
 * excludes anything at or after `session.startedAt`, so it's safe either
 * way. Reference: `newBests` (322).
 */
export function newBests(sessions: readonly Session[], session: Session): NewBest[] {
  const out: NewBest[] = []
  for (const ex of session.exercises) {
    const top = ex.sets.reduce((m, s) => Math.max(m, s.weight), 0)
    // Compared in the session's own unit, so `top` (already in that unit)
    // and `prev` are on the same scale and the reported weight is labelled
    // correctly by the caller.
    const prev = bestBefore(sessions, ex.name, session.startedAt, session.unit)
    if (prev > 0 && top > prev) out.push({ name: ex.name, weight: top })
  }
  return out
}

/**
 * Names of every exercise ever logged, most-frequent first. Reference:
 * `exNames` (401).
 */
export function exNames(sessions: readonly Session[]): string[] {
  const counts = new Map<string, number>()
  for (const session of allSessions(sessions)) {
    for (const ex of session.exercises) {
      counts.set(ex.name, (counts.get(ex.name) ?? 0) + 1)
    }
  }
  return [...counts.keys()].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
}

export interface HomeStats {
  /** Sessions started in the last 7 days (strictly after `now - 7d`). */
  thisWeek: number
  /** Sessions started in the last 30 days (strictly after `now - 30d`). */
  last30Days: number
  /** Every session ever logged. */
  allTime: number
}

/** The Home screen's three stat tiles. Reference: `vHome` (378). */
export function homeStats(sessions: readonly Session[], now: number): HomeStats {
  return {
    thisWeek: sessions.filter((s) => s.startedAt > now - 7 * DAY_MS).length,
    last30Days: sessions.filter((s) => s.startedAt > now - 30 * DAY_MS).length,
    allTime: sessions.length,
  }
}

/**
 * The coach's mood, in priority order (reference: `moodNow`, 323–330):
 *
 * 1. `party`  — the most recent session finished within the last 12 hours.
 * 2. `sleepy` — the most recent session was 4+ days ago.
 * 3. `fired`  — the next workout's T1 lift is prescribed above its all-time
 *    best (a PR attempt is on deck).
 * 4. `happy`  — none of the above.
 *
 * Takes `now` explicitly rather than reading the clock — see module doc.
 */
export function moodNow(sessions: readonly Session[], program: Program, unit: Unit, now: number): MoodState {
  const ordered = allSessions(sessions)
  const last = ordered[0]

  if (last !== undefined && now - last.startedAt < 12 * 60 * 60 * 1000) {
    const bests = newBests(sessions, last)
    const first = bests[0]
    return {
      mood: 'party',
      text:
        first !== undefined
          // `first.weight` was read out of `last.exercises[].sets[].weight`,
          // which is recorded in `last.unit` — NOT necessarily the display
          // `unit` passed in (those diverge after a unit switch, NOTES §4
          // B2: history keeps its original unit and converts at display
          // time). Label it with the unit it's actually in.
          ? `New best: ${shortName(first.name)} ${formatWeight(first.weight, last.unit)}!`
          : `Workout ${last.letter} logged — party time!`,
    }
  }

  if (last !== undefined && now - last.startedAt > 4 * DAY_MS) {
    const days = Math.floor((now - last.startedAt) / DAY_MS)
    return { mood: 'sleepy', text: `${days} days since your last lift… zzz` }
  }

  const upcoming = nextLetter(program)
  const t1 = (program.workouts[upcoming] ?? []).find((e) => e.tier === 1)
  if (t1 !== undefined) {
    // `now + 1` so a session logged at exactly `now` still counts as prior
    // history (mirrors the reference's `bestBefore(t1.name, now+1)`, 328).
    //
    // Compared in `program.unit`, because that's the unit `t1.weight` is
    // stored in; displayed in `unit`, the user's current display unit. The
    // two diverge if units were switched without re-gridding the program
    // (NOTES §4), and conflating them would label a pounds figure as kilos.
    const best = bestBefore(sessions, t1.name, now + 1, program.unit)
    if (best > 0 && t1.weight > best) {
      const shown = convertWeight(t1.weight, program.unit, unit)
      return { mood: 'fired', text: `PR attempt on deck: ${shortName(t1.name)} ${formatWeight(shown, unit)}` }
    }
  }

  return { mood: 'happy', text: 'Ready when you are' }
}
