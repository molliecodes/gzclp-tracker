/**
 * The shell: providers, boot gate, and which screen is on.
 *
 * Deliberately thin. Screens read the store themselves, so this file only
 * decides *what* is mounted and hands over the few things a screen can't know:
 * navigation callbacks and the one-shot celebration after a save.
 *
 * Three things here are load-bearing rather than incidental:
 *
 * 1. **Nothing renders until `hydrate()` resolves.** The reference picks its
 *    first view from a synchronous localStorage read (lines 188–191); Dexie is
 *    async, so a screen chosen before the in-progress workout is known would
 *    flash Home over a live workout (NOTES §6, B4).
 * 2. **The nav is hidden during a workout** (reference line 461), and the
 *    rest timer is mounted by `Workout` alone. Mounting it here as well would
 *    mean two intervals, a double chime and a double vibrate.
 * 3. **Only the active screen is mounted**, not all five with four hidden.
 *    Home's celebration latch is per-mount, so navigating away has to actually
 *    unmount it for the next save to be able to celebrate again.
 */

import { useEffect, useRef, useState } from 'react'
import type { StorageAdapter } from './types'
import { useAppStore } from './state/appStore'
import { StoreProvider, useStore } from './state/store'
import { DisplayProvider } from './ui/display'
import { ToastProvider } from './ui/components/Toast'
import { Nav, type View } from './ui/components/Nav'
import { UpdatePrompt } from './ui/components/UpdatePrompt'
import { Home } from './ui/screens/Home'
import { Workouts } from './ui/screens/Workouts'
import { Progress } from './ui/screens/Progress'
import { Program } from './ui/screens/Program'
import { Setup } from './ui/screens/Setup'
import { Workout } from './ui/screens/Workout'

/**
 * `storage` is injectable so the boot-gate test can drive a real adapter over
 * an in-memory IndexedDB instead of the app's singleton. Production passes
 * nothing.
 */
export function App({ storage }: { storage?: StorageAdapter } = {}) {
  const store = useAppStore(storage)

  return (
    <StoreProvider value={store}>
      <DisplayProvider unit={store.settings.unit} programUnit={store.program.unit}>
        <ToastProvider>
          <Shell />
          {/* Outside Shell so it survives every screen change, and inside the
              providers so it can see whether a workout is running. */}
          <UpdatePrompt />
        </ToastProvider>
      </DisplayProvider>
    </StoreProvider>
  )
}

/**
 * Sits inside the providers and reads the store through context rather than
 * taking it as a prop, so a test can mount it against a fake store.
 */
export function Shell() {
  const { status, active } = useStore()
  const [view, setView] = useState<View>('home')
  const [inWorkout, setInWorkout] = useState(false)
  const [celebrate, setCelebrate] = useState(false)
  /** Bumped on save so Home remounts and its per-mount latch can fire. */
  const [homeKey, setHomeKey] = useState(0)
  const resumedOnce = useRef(false)

  // On the first ready render, drop straight into a workout that was left in
  // progress — the reference's `view = A ? "workout" : "home"` (line 191).
  useEffect(() => {
    if (status !== 'ready' || resumedOnce.current) return
    resumedOnce.current = true
    if (active !== null) setInWorkout(true)
  }, [status, active])

  // Home consumes `celebrate` into local state on mount, so clearing the prop
  // straight afterwards is harmless and stops a later visit re-firing it.
  useEffect(() => {
    if (!celebrate) return
    const timer = setTimeout(() => setCelebrate(false), 0)
    return () => clearTimeout(timer)
  }, [celebrate])

  if (status === 'loading') {
    return (
      <div className="app">
        <p className="mut">Loading…</p>
      </div>
    )
  }

  if (status === 'setup') {
    return (
      <div className="app">
        <Setup />
      </div>
    )
  }

  if (inWorkout && active !== null) {
    return (
      <div className="app">
        <Workout
          onBack={() => setInWorkout(false)}
          onSaved={() => {
            setInWorkout(false)
            setView('home')
            setHomeKey((k) => k + 1)
            setCelebrate(true)
          }}
        />
      </div>
    )
  }

  const openWorkout = () => setInWorkout(true)

  return (
    <>
      <div className="app">
        {view === 'home' ? (
          <Home
            key={homeKey}
            now={Date.now()}
            celebrate={celebrate}
            onResume={openWorkout}
            onStarted={openWorkout}
          />
        ) : null}
        {view === 'workouts' ? <Workouts onResume={openWorkout} onStarted={openWorkout} /> : null}
        {view === 'progress' ? <Progress /> : null}
        {view === 'program' ? <Program /> : null}
      </div>
      <Nav
        view={view}
        onChange={(next) => {
          setView(next)
          window.scrollTo(0, 0)
        }}
      />
    </>
  )
}

