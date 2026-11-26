// @vitest-environment jsdom
//
// The only test in phase-2 scope that mounts `useAppStore()` itself, rather
// than driving `createAppStore()` directly (see appStore.test.ts for why
// the engine is framework-free and the rest of the suite avoids jsdom
// entirely). This exists so the React binding — `useSyncExternalStore`
// wiring, the hydrate effect, the visibility/pagehide listeners — is
// exercised at least once instead of shipping untested.
import 'fake-indexeddb/auto'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDb, type GzclpDb } from '../data/db'
import { createStorage, type DexieStorage } from '../data/storage'
import { useAppStore } from './appStore'
import type { Program } from '../types'

let counter = 0
let db: GzclpDb
let storage: DexieStorage

beforeEach(() => {
  counter += 1
  db = createDb(`gzclp-useappstore-test-${Date.now()}-${counter}`)
  storage = createStorage(db)
})

afterEach(async () => {
  await db.delete()
})

function program(): Program {
  return {
    unit: 'lb',
    order: ['A', 'B', 'C', 'D'],
    workouts: {
      A: [{ id: 'A1', name: 'Test Lift', tier: 1, weight: 100, stage: 0, increment: 5, restSeconds: 90 }],
      B: [],
      C: [],
      D: [],
    },
    last: null,
    lastDate: null,
    updatedAt: 0,
  }
}

describe('useAppStore', () => {
  it('starts "loading", then resolves to "setup" with no stored program', async () => {
    const { result } = renderHook(() => useAppStore(storage))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('setup'))
  })

  it('resolves to "ready" with the stored program, and actions update the rendered state', async () => {
    await storage.saveProgram(program())
    const { result } = renderHook(() => useAppStore(storage))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.program.workouts.A[0]?.weight).toBe(100)

    act(() => {
      result.current.actions.startWorkout('A')
    })

    expect(result.current.active).not.toBeNull()
    expect(result.current.active?.letter).toBe('A')

    act(() => {
      result.current.actions.toggleSet(0, 0)
    })
    expect(result.current.active?.exercises[0]?.sets[0]?.done).toBe(true)
  })
})
