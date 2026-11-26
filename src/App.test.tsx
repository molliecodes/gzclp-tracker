// @vitest-environment jsdom
/**
 * Boot-gate tests for the shell.
 *
 * Everything else in the suite tests a screen against a hand-built store.
 * This file is the only place the *real* store, real Dexie (over an in-memory
 * IndexedDB) and the real screens run together, which is the only way to catch
 * the failure NOTES §6 B4 describes: the reference picks its first view from a
 * synchronous localStorage read, Dexie is async, and a shell that renders
 * before hydration resolves will flash Home over a live workout.
 */

import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { StrictMode } from 'react'
import { App } from './App'
import { createStorage, type DexieStorage } from './data/storage'
import { createDb } from './data/db'
import { testActiveWorkout, testProgram, testSettings } from './state/testStore'

let storage: DexieStorage | null = null
let dbCount = 0

/** A separate database per test, so one test's state can't leak into another. */
function freshStorage(): DexieStorage {
  dbCount += 1
  storage = createStorage(createDb(`app-boot-test-${dbCount}`))
  return storage
}

afterEach(async () => {
  cleanup()
  if (storage !== null) {
    await storage.clear()
    storage = null
  }
})

function mount(adapter: DexieStorage) {
  return render(
    <StrictMode>
      <App storage={adapter} />
    </StrictMode>,
  )
}

describe('boot gate', () => {
  it('shows first-run setup when there is no stored program', async () => {
    const adapter = freshStorage()
    mount(adapter)
    expect(await screen.findByText('Hello!')).toBeDefined()
    // The nav is for a configured app; setup has nowhere to navigate to.
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('shows Home with the stored name once a program exists', async () => {
    const adapter = freshStorage()
    await adapter.saveProgram(testProgram())
    await adapter.saveSettings(testSettings({ userName: 'Ada' }))

    mount(adapter)
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Ada')
    })
    expect(screen.queryByText('Hello!')).toBeNull()
    expect(screen.getByRole('navigation')).toBeDefined()
  })

  // The B4 case. If the shell chose a screen before hydration finished, this
  // would land on Home and the workout would look lost.
  it('resumes straight into a workout left in progress, with the nav hidden', async () => {
    const adapter = freshStorage()
    await adapter.saveProgram(testProgram())
    await adapter.saveSettings(testSettings())
    await adapter.saveActive(testActiveWorkout({ letter: 'B' }))

    mount(adapter)
    expect(await screen.findByText('Workout B')).toBeDefined()
    // Hidden during a workout (reference line 461) so it can't sit under the
    // fixed rest timer.
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('never renders Home before hydration resolves', async () => {
    const adapter = freshStorage()
    await adapter.saveProgram(testProgram())
    await adapter.saveSettings(testSettings())
    await adapter.saveActive(testActiveWorkout({ letter: 'C' }))

    mount(adapter)
    // Synchronously after mount the store is still loading, so neither the
    // workout nor Home is on screen — a loading line is.
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.getByText('Loading…')).toBeDefined()
    expect(await screen.findByText('Workout C')).toBeDefined()
  })
})
