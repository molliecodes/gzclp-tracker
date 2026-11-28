/**
 * Asks the browser not to evict this app's data.
 *
 * Everything lives in IndexedDB on one device — there is no server copy
 * (phases 4 and 5 were deliberately dropped so the training history never
 * leaves the phone). That makes eviction the single worst thing that can
 * happen to it: browsers are allowed to clear "best-effort" storage when the
 * device is low on space, silently and without asking.
 *
 * `navigator.storage.persist()` upgrades the origin to "persistent", which
 * means the browser will only clear it if the user explicitly does. It can be
 * refused — Safari in particular grants it inconsistently, and historically
 * not at all — so this never throws, never blocks, and reports honestly
 * rather than claiming protection it didn't get. The Settings screen shows
 * the real answer so it can be checked on the actual device instead of
 * assumed.
 */

export type PersistenceState = 'persisted' | 'best-effort' | 'unsupported'

export interface StorageReport {
  state: PersistenceState
  /** Bytes used by this origin, where the browser will say. */
  usage: number | null
  /** Bytes the browser is willing to give, where it will say. */
  quota: number | null
}

function manager(): StorageManager | null {
  if (typeof navigator === 'undefined') return null
  const storage = navigator.storage as StorageManager | undefined
  return storage ?? null
}

/**
 * Requests persistent storage, returning what was actually granted.
 *
 * Safe to call on every launch: if the origin is already persisted the
 * browser resolves immediately without re-prompting, and some browsers only
 * grant it once a site has been used enough to look worth keeping — so an
 * early refusal can turn into a grant later.
 */
export async function requestPersistentStorage(): Promise<PersistenceState> {
  const storage = manager()
  if (storage === null || typeof storage.persist !== 'function') return 'unsupported'
  try {
    if (typeof storage.persisted === 'function' && (await storage.persisted())) {
      return 'persisted'
    }
    return (await storage.persist()) ? 'persisted' : 'best-effort'
  } catch {
    // A browser that throws here is one that can't offer the guarantee.
    return 'unsupported'
  }
}

/** Current state plus usage, for display. Never throws. */
export async function storageReport(): Promise<StorageReport> {
  const storage = manager()
  if (storage === null) return { state: 'unsupported', usage: null, quota: null }

  let state: PersistenceState = 'unsupported'
  try {
    if (typeof storage.persisted === 'function') {
      state = (await storage.persisted()) ? 'persisted' : 'best-effort'
    }
  } catch {
    state = 'unsupported'
  }

  let usage: number | null = null
  let quota: number | null = null
  try {
    if (typeof storage.estimate === 'function') {
      const estimate = await storage.estimate()
      usage = estimate.usage ?? null
      quota = estimate.quota ?? null
    }
  } catch {
    /* leave null — an estimate is a nicety, not a requirement */
  }

  return { state, usage, quota }
}

/** "55 KB" / "1.3 MB". Returns null when the browser won't estimate. */
export function formatBytes(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes)) return null
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
