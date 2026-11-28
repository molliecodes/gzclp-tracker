import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatBytes, requestPersistentStorage, storageReport } from './persistence'

/**
 * The point of these is the failure paths. There is no server copy of the
 * training history, so an app that *claimed* persistence it never got would
 * be worse than one that admits it doesn't know — the user would skip the
 * CSV backups on the strength of a false promise.
 */

const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

function withStorage(storage: unknown): void {
  Object.defineProperty(globalThis, 'navigator', {
    value: { storage },
    configurable: true,
  })
}

afterEach(() => {
  if (original === undefined) {
    Reflect.deleteProperty(globalThis, 'navigator')
  } else {
    Object.defineProperty(globalThis, 'navigator', original)
  }
  vi.restoreAllMocks()
})

describe('requestPersistentStorage', () => {
  it('reports unsupported when the browser has no StorageManager', async () => {
    withStorage(undefined)
    expect(await requestPersistentStorage()).toBe('unsupported')
  })

  it('does not re-request when the origin is already persisted', async () => {
    const persist = vi.fn(async () => true)
    withStorage({ persisted: async () => true, persist })
    expect(await requestPersistentStorage()).toBe('persisted')
    expect(persist).not.toHaveBeenCalled()
  })

  it('requests, and reports the grant', async () => {
    withStorage({ persisted: async () => false, persist: async () => true })
    expect(await requestPersistentStorage()).toBe('persisted')
  })

  // Safari grants this inconsistently. A refusal must surface as
  // "best-effort", not be rounded up to success.
  it('reports best-effort when the request is refused', async () => {
    withStorage({ persisted: async () => false, persist: async () => false })
    expect(await requestPersistentStorage()).toBe('best-effort')
  })

  it('never throws when the browser throws', async () => {
    withStorage({
      persisted: async () => {
        throw new Error('nope')
      },
      persist: async () => true,
    })
    expect(await requestPersistentStorage()).toBe('unsupported')
  })
})

describe('storageReport', () => {
  it('returns usage alongside the state', async () => {
    withStorage({
      persisted: async () => true,
      estimate: async () => ({ usage: 56_157, quota: 1_000_000_000 }),
    })
    const report = await storageReport()
    expect(report.state).toBe('persisted')
    expect(report.usage).toBe(56_157)
  })

  // An estimate is a nicety; losing it must not lose the state too.
  it('still reports state when estimate() fails', async () => {
    withStorage({
      persisted: async () => false,
      estimate: async () => {
        throw new Error('nope')
      },
    })
    const report = await storageReport()
    expect(report.state).toBe('best-effort')
    expect(report.usage).toBeNull()
  })
})

describe('formatBytes', () => {
  it('formats across the range the app will actually see', () => {
    expect(formatBytes(512)).toBe('512 B')
    // The measured size of ~8 months of real training history.
    expect(formatBytes(56_157)).toBe('55 KB')
    expect(formatBytes(1_363_148)).toBe('1.3 MB')
  })

  it('returns null when the browser would not say', () => {
    expect(formatBytes(null)).toBeNull()
  })
})
