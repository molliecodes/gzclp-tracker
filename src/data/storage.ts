/**
 * `StorageAdapter` over Dexie. Together with `db.ts` this is the only place in
 * the app that knows Dexie exists.
 */

import { createDb, type GzclpDb } from './db'
import type {
  ActiveWorkout,
  HydratedState,
  Program,
  Session,
  Settings,
  StorageAdapter,
} from '../types'

/** The adapter, plus the handle tests need to tear the database down. */
export interface DexieStorage extends StorageAdapter {
  readonly db: GzclpDb
}

/**
 * Factory so tests get an isolated database per test. Pass a `GzclpDb` from
 * `createDb(uniqueName)`; the app uses the default.
 */
export function createStorage(db: GzclpDb = createDb()): DexieStorage {
  return {
    db,

    /**
     * One awaited read of everything the first paint needs (NOTES §6, B4).
     * The caller awaits exactly once, so the app cannot pick a screen before it
     * knows whether a workout is in progress. There are deliberately no
     * per-slice async getters — they would re-open that race.
     */
    async hydrate(): Promise<HydratedState> {
      const [programRow, settingsRow, activeRow, sessions] = await Promise.all([
        db.singletons.get('program'),
        db.singletons.get('settings'),
        db.singletons.get('active'),
        db.sessions.orderBy('startedAt').reverse().toArray(),
      ])
      // The `key` check narrows `SingletonRow`, so each slice comes back typed
      // without a cast; a row that is absent and one whose value was cleared
      // both read as null.
      return {
        program: programRow?.key === 'program' ? programRow.value : null,
        settings: settingsRow?.key === 'settings' ? settingsRow.value : null,
        active: activeRow?.key === 'active' ? activeRow.value : null,
        sessions,
      }
    },

    async saveProgram(program: Program): Promise<void> {
      await db.singletons.put({ key: 'program', value: program })
    },

    async saveSettings(settings: Settings): Promise<void> {
      await db.singletons.put({ key: 'settings', value: settings })
    },

    /** `null` clears the in-progress workout. */
    async saveActive(active: ActiveWorkout | null): Promise<void> {
      await db.singletons.put({ key: 'active', value: active })
    },

    /** Upsert by id (B1). */
    async putSession(session: Session): Promise<void> {
      await db.sessions.put(session)
    },

    /**
     * Upsert by id. `bulkPut` replaces rows whose id already exists, so a
     * second import of the same CSV converges on the same row count instead of
     * duplicating every session.
     */
    async putSessions(sessions: Session[]): Promise<void> {
      if (sessions.length === 0) return
      await db.sessions.bulkPut(sessions)
    },

    /** Newest first by `startedAt`. */
    async listSessions(limit?: number): Promise<Session[]> {
      const ordered = db.sessions.orderBy('startedAt').reverse()
      if (limit === undefined) return ordered.toArray()
      if (limit <= 0) return []
      return ordered.limit(limit).toArray()
    },

    async deleteSession(id: string): Promise<void> {
      await db.sessions.delete(id)
    },

    async clear(): Promise<void> {
      await Promise.all([db.singletons.clear(), db.sessions.clear()])
    },
  }
}

let appStorage: DexieStorage | null = null

/**
 * The app's single instance, created on first use. Lazy rather than a
 * module-level `const` so importing this module has no side effects — tests
 * build their own via `createStorage(createDb(uniqueName))`.
 */
export function getStorage(): DexieStorage {
  appStorage ??= createStorage()
  return appStorage
}
