/**
 * Session id minting, shared by the app's save path and the CSV importer.
 *
 * These two paths have to agree exactly, or re-importing this app's own
 * export duplicates history (NOTES §7, B1). They agree only if the app's ids
 * are built at the *same precision the CSV can carry*: the exporter renders
 * timestamps to the minute (reference `hevyTime`, 478), so seconds and
 * milliseconds are unrecoverable from an export. The app therefore floors
 * `startedAt` to the minute before minting an id — not the importer's job to
 * guess them back.
 *
 * Getting this wrong is invisible until someone exports and re-imports, which
 * is exactly what happens when they move to a new phone. `sessionId.test.ts`
 * pins the round trip.
 */

const MINUTE_MS = 60_000

/** Drops seconds and milliseconds, the precision a CSV export can't carry. */
export function floorToMinute(ms: number): number {
  return Math.floor(ms / MINUTE_MS) * MINUTE_MS
}

/**
 * Id for a session this app logged. `startedAt` may be a raw `Date.now()`
 * reading; it is floored here so the value is identical to what the importer
 * reconstructs from the exported timestamp.
 *
 * Store the floored value in `Session.startedAt` too, so the record and its
 * id can't disagree — `sessionStartedAt` below is the one to call.
 */
export function appSessionId(startedAt: number): string {
  return `app:${floorToMinute(startedAt)}`
}

/**
 * The value to persist as `Session.startedAt`. Minute-granular, matching both
 * `Session.date` (which is local-ISO to the minute) and the id.
 *
 * Note this is deliberately *not* the same as `ActiveWorkout.startedAt`, which
 * keeps full millisecond precision because the elapsed-time clock and the
 * session's `minutes` are measured from it.
 */
export function sessionStartedAt(activeStartedAt: number): number {
  return floorToMinute(activeStartedAt)
}
