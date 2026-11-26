/**
 * The store seam: context, provider, and the `useStore()` hook every screen
 * calls.
 *
 * Split out from the implementation deliberately. Screens depend only on this
 * file and on `contract.ts`, so the screens and the state implementation can
 * be built independently — and a screen test can mount a hand-built store
 * (see `testStore.ts`) without Dexie, a real workout, or a clock.
 */

import { createContext, useContext, type ReactNode } from 'react'
import type { AppStore } from './contract'

const StoreContext = createContext<AppStore | null>(null)

export function StoreProvider({ value, children }: { value: AppStore; children: ReactNode }) {
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): AppStore {
  const store = useContext(StoreContext)
  if (store === null) {
    throw new Error('useStore must be called inside a <StoreProvider>')
  }
  return store
}
