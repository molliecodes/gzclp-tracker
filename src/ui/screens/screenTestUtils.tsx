/**
 * Test-only helpers for the Home/Workouts/Progress screen tests. Not imported
 * by any app code.
 *
 * Every screen needs both providers — the store and the display boundary — so
 * mounting one by hand in four test files would drift. Screens render inside
 * `StrictMode` here on purpose: it is what `main.tsx` uses, and the one-shot
 * `celebrate` latch exists precisely because StrictMode double-invokes
 * effects, so a test that skipped it would not be testing the hazard.
 *
 * Fixture names and weights are invented. Nothing from `_reference/` belongs
 * here — that's one person's real training data (NOTES §2).
 */

import { StrictMode, type ReactElement } from 'react'
import { render, type RenderResult } from '@testing-library/react'
import type { Session } from '../../types'
import type { AppStore } from '../../state/contract'
import { StoreProvider } from '../../state/store'
import { makeTestStore, type TestStoreOverrides } from '../../state/testStore'
import { isoLocal } from '../../engine/format'
import { DisplayProvider } from '../display'

export type ScreenRender = Omit<RenderResult, 'rerender'> & {
  store: AppStore
  rerender: (element: ReactElement) => void
}

export function renderScreen(
  element: ReactElement,
  overrides: TestStoreOverrides = {},
): ScreenRender {
  const store = makeTestStore(overrides)
  const wrap = (el: ReactElement) => (
    <StrictMode>
      <StoreProvider value={store}>
        <DisplayProvider unit={store.settings.unit} programUnit={store.program.unit}>
          {el}
        </DisplayProvider>
      </StoreProvider>
    </StrictMode>
  )
  const result = render(wrap(element))
  return {
    ...result,
    store,
    rerender: (next: ReactElement) => result.rerender(wrap(next)),
  }
}

/** A logged session, defaulted around its `startedAt`. */
export function testSession(
  overrides: Partial<Session> & { startedAt: number },
): Session {
  return {
    id: `app:${overrides.startedAt}`,
    date: isoLocal(overrides.startedAt),
    letter: 'A',
    minutes: 45,
    source: 'app',
    unit: 'lb',
    exercises: [],
    ...overrides,
  }
}
