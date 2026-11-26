/**
 * Dexie schema. Dexie is confined to this file and `storage.ts` — nothing else
 * in the app imports it, so a sync backend can replace the pair later by
 * implementing `StorageAdapter` (types.ts) and nothing else has to change.
 *
 * Layout:
 * - `singletons` — one row each for `program`, `settings` and `active`. Keeping
 *   them in one table means `hydrate()` reads three keys from one store, and
 *   `saveActive(null)` is a plain write of `value: null` rather than a delete,
 *   so "no workout in progress" and "never written" stay distinguishable if we
 *   ever need them to be.
 * - `sessions` — keyed by `Session.id` (deterministic; see `csv/hevy.ts`), so
 *   `put` upserts and re-importing a CSV converges instead of duplicating a
 *   user's entire history.
 */

import Dexie, { type Table } from 'dexie'
import type { ActiveWorkout, Program, Session, Settings } from '../types'

export const DB_NAME = 'gzclp'

export type SingletonKey = 'program' | 'settings' | 'active'

/**
 * Discriminated so reads come back typed without a cast. `value: null` is a
 * deliberate "cleared" state, not an absent row.
 */
export type SingletonRow =
  | { key: 'program'; value: Program | null }
  | { key: 'settings'; value: Settings | null }
  | { key: 'active'; value: ActiveWorkout | null }

export class GzclpDb extends Dexie {
  // `declare` rather than `prop!: T`: the tsconfig targets ES2022, so
  // `useDefineForClassFields` is on and a bare field declaration would emit a
  // `defineProperty(..., undefined)` that clobbers the table Dexie installs.
  declare singletons: Table<SingletonRow, SingletonKey>
  declare sessions: Table<Session, string>

  constructor(name: string = DB_NAME) {
    super(name)
    this.version(1).stores({
      singletons: '&key',
      // `startedAt` for newest-first listing, `letter` for "last time you did
      // workout B" lookups.
      sessions: 'id, startedAt, letter',
    })
  }
}

/**
 * Factory rather than a module-level instance so tests can build an isolated
 * database per test (pass a unique name) and delete it afterwards.
 */
export function createDb(name: string = DB_NAME): GzclpDb {
  return new GzclpDb(name)
}
