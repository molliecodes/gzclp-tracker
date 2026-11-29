// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ActiveExercise, ActiveSet, ActiveWorkout, EvaluateResult } from '../../types'
import type { TestStoreOverrides } from '../../state/testStore'
import { isAudioArmed, resetAudioForTests } from '../audio'
import { renderScreen } from './screenTestUtils'
import { Workout } from './Workout'

/**
 * Invented lifts and round numbers only — nothing from `_reference/`, which is
 * one person's real training data (NOTES §2).
 *
 * `testStore.ts` has no active-workout builder and belongs to another agent,
 * so the fixture lives here. It mirrors what `startWorkout` produces: a T1 at
 * 5×3+ with an AMRAP final set, a T2 at 3×10 with none, and a T3 at 3×15+ with
 * one.
 */

function set(id: string, overrides: Partial<ActiveSet> = {}): ActiveSet {
  return {
    id,
    prescribedWeight: 100,
    targetReps: 3,
    weight: '100',
    reps: '',
    isAmrap: false,
    isPrescribed: true,
    done: false,
    ...overrides,
  }
}

function exercises(): ActiveExercise[] {
  return [
    {
      id: 'e1',
      name: 'Test Press (Barbell)',
      tier: 1,
      stage: 0,
      prescribedWeight: 120,
      restSeconds: 180,
      previous: [
        { weight: 115, reps: 3 },
        { weight: 115, reps: 3 },
      ],
      sets: Array.from({ length: 5 }, (_, i) =>
        set(`e1s${i}`, {
          prescribedWeight: 120,
          weight: '120',
          targetReps: 3,
          isAmrap: i === 4,
        }),
      ),
    },
    {
      id: 'e2',
      name: 'Test Row (Barbell)',
      tier: 2,
      stage: 0,
      prescribedWeight: 80,
      restSeconds: 150,
      previous: null,
      sets: Array.from({ length: 3 }, (_, i) =>
        set(`e2s${i}`, { prescribedWeight: 80, weight: '80', targetReps: 10 }),
      ),
    },
    {
      id: 'e3',
      name: 'Test Pulldown (Machine)',
      tier: 3,
      stage: 0,
      prescribedWeight: 40,
      restSeconds: 90,
      previous: null,
      sets: Array.from({ length: 3 }, (_, i) =>
        set(`e3s${i}`, {
          prescribedWeight: 40,
          weight: '40',
          targetReps: 15,
          isAmrap: i === 2,
        }),
      ),
    },
  ]
}

function makeActive(overrides: Partial<ActiveWorkout> = {}): ActiveWorkout {
  return {
    letter: 'A',
    startedAt: Date.now() - 95_000,
    updatedAt: Date.now(),
    rest: null,
    exercises: exercises(),
    ...overrides,
  }
}

/**
 * Mounts through the shared `renderScreen`, which supplies both providers and
 * — the part that matters here — `StrictMode`, exactly as `main.tsx` does.
 * Double-invoked effects are the hazard for a screen built out of private
 * intervals and one-shot refs, so the tests run with them on.
 */
function mount(overrides: TestStoreOverrides = {}) {
  return renderScreen(<Workout onBack={() => undefined} onSaved={() => undefined} />, {
    active: makeActive(),
    ...overrides,
  })
}

/**
 * A workout with one set already checked off. Finish is refused while nothing
 * is logged — saving an empty workout would write a zero-set session and still
 * advance the rotation — so any test that opens the finish sheet needs at
 * least one completed set to get there.
 */
function makeActiveWithOneSetDone(): ActiveWorkout {
  const base = makeActive()
  const first = base.exercises[0]
  if (first === undefined) throw new Error('fixture bug: no exercises')
  const firstSet = first.sets[0]
  if (firstSet === undefined) throw new Error('fixture bug: no sets')
  return {
    ...base,
    exercises: [
      { ...first, sets: [{ ...firstSet, done: true, weight: '120', reps: '3' }, ...first.sets.slice(1)] },
      ...base.exercises.slice(1),
    ],
  }
}

// Vitest runs without `globals: true`, so Testing Library's automatic cleanup
// never registers itself — without this, every render stays in the document
// and queries match across tests.
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Workout screen', () => {
  it('shows the letter, the elapsed clock and one card per exercise', () => {
    const { container } = mount()
    expect(screen.getByText('Workout A')).toBeTruthy()
    // `mmss` ceils, so 95s in gives 1:36; allow the second it may take to run.
    expect(screen.getByRole('timer', { name: 'Elapsed time' }).textContent).toMatch(/^1:3[67]$/)
    expect(container.querySelectorAll('section.card')).toHaveLength(3)
    expect(screen.getByText(/5×3\+ at 120 lb/)).toBeTruthy()
  })

  it('shows the T3 progression note only on the T3 card', () => {
    const { container } = mount()
    const cards = container.querySelectorAll('section.card')
    const third = cards[2]
    expect(third).toBeTruthy()
    expect(third?.textContent).toContain('up when last set hits 25')
    expect(cards[0]?.textContent).not.toContain('up when last set hits 25')
  })

  it('checking a set calls toggleSet with the exercise and set index', () => {
    const toggleSet = vi.fn()
    mount({ actions: { toggleSet } })
    const cards = document.querySelectorAll('section.card')
    const second = cards[1]
    expect(second).toBeTruthy()
    if (!(second instanceof HTMLElement)) throw new Error('no second card')
    fireEvent.click(within(second).getByRole('button', { name: 'Complete set 2' }))
    expect(toggleSet).toHaveBeenCalledWith(1, 1)
  })

  it('typing a weight calls editSet and keeps the typed text across clock ticks', () => {
    vi.useFakeTimers()
    const editSet = vi.fn()
    mount({ actions: { editSet } })
    const cards = document.querySelectorAll('section.card')
    const first = cards[0]
    if (!(first instanceof HTMLElement)) throw new Error('no first card')
    const field = within(first).getByLabelText('Weight set 1')
    if (!(field instanceof HTMLInputElement)) throw new Error('not an input')

    fireEvent.change(field, { target: { value: '125' } })
    expect(editSet).toHaveBeenCalledWith(0, 0, 'weight', '125')

    // Four ticks a second for four seconds. A controlled input would have been
    // reset to the store's value by the first of them; an uncontrolled one
    // keeps what was typed. This is the B3 regression guard.
    act(() => {
      vi.advanceTimersByTime(4000)
    })
    expect(field.value).toBe('125')
    expect(document.activeElement === field || field.value === '125').toBe(true)
  })

  it('marks the last set as AMRAP for T1 and T3 but never for T2', () => {
    const { container } = mount()
    const cards = container.querySelectorAll('section.card')
    const amrapIndexes = Array.from(cards).map((card) =>
      Array.from(card.querySelectorAll('.sn')).findIndex((n) => n.classList.contains('am')),
    )
    expect(amrapIndexes).toEqual([4, -1, 2])
    expect(container.querySelectorAll('.sn.am')).toHaveLength(2)

    // The explanatory note appears exactly on the cards that have one.
    expect(container.querySelectorAll('.note')).toHaveLength(2)
  })

  it('adds and removes sets through the store', () => {
    const addSet = vi.fn()
    const removeSet = vi.fn()
    mount({ actions: { addSet, removeSet } })
    const cards = document.querySelectorAll('section.card')
    const third = cards[2]
    if (!(third instanceof HTMLElement)) throw new Error('no third card')
    fireEvent.click(within(third).getByRole('button', { name: '+ Add set' }))
    fireEvent.click(within(third).getByRole('button', { name: '− Remove set' }))
    expect(addSet).toHaveBeenCalledWith(2)
    expect(removeSet).toHaveBeenCalledWith(2)
  })

  it('hides remove-set when only one set is left', () => {
    const active = makeActive()
    const only = active.exercises[0]
    if (only === undefined) throw new Error('no exercise')
    const kept = only.sets[0]
    if (kept === undefined) throw new Error('no set')
    mount({ active: { ...active, exercises: [{ ...only, sets: [kept] }] } })
    expect(screen.queryByRole('button', { name: '− Remove set' })).toBeNull()
  })

  it('needs two taps to discard', () => {
    const discardWorkout = vi.fn()
    mount({ actions: { discardWorkout } })
    const button = screen.getByRole('button', { name: 'Discard workout' })
    fireEvent.click(button)
    expect(discardWorkout).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Tap again to discard' }))
    expect(discardWorkout).toHaveBeenCalledTimes(1)
  })

  it('disarms discard when any other action is tapped', () => {
    const discardWorkout = vi.fn()
    mount({ actions: { discardWorkout } })
    fireEvent.click(screen.getByRole('button', { name: 'Discard workout' }))
    expect(screen.getByRole('button', { name: 'Tap again to discard' })).toBeTruthy()

    const cards = document.querySelectorAll('section.card')
    const first = cards[0]
    if (!(first instanceof HTMLElement)) throw new Error('no first card')
    fireEvent.click(within(first).getByRole('button', { name: 'Complete set 1' }))

    const discard = screen.getByRole('button', { name: 'Discard workout' })
    fireEvent.click(discard)
    expect(discardWorkout).not.toHaveBeenCalled()
  })

  describe('finish sheet', () => {
    const results: EvaluateResult[] = [
      {
        exerciseId: 'e1',
        name: 'Test Press (Barbell)',
        tier: 1,
        nextWeight: 125,
        nextStage: 0,
        nextBase: undefined,
        outcome: 'hit',
        message: 'Hit it → 125 lb, 5×3+',
      },
      {
        exerciseId: 'e2',
        name: 'Test Row (Barbell)',
        tier: 2,
        nextWeight: 80,
        nextStage: 1,
        nextBase: 80,
        outcome: 'miss',
        message: 'Missed → 3×8 at 80 lb',
      },
      {
        exerciseId: 'e3',
        name: 'Test Pulldown (Machine)',
        tier: 3,
        nextWeight: 40,
        nextStage: 0,
        nextBase: undefined,
        outcome: 'hold',
        message: 'Stay at 40 lb until last set hits 25',
      },
    ]

    it('renders one row per exercise and saves the edited next weights', async () => {
      const saveWorkout = vi.fn(async () => ({
        session: {
          id: 'app:0',
          startedAt: 0,
          date: '2030-03-01T18:00',
          letter: 'A' as const,
          minutes: 42,
          source: 'app' as const,
          unit: 'lb' as const,
          exercises: [],
        },
        newBests: [],
      }))
      mount({
        active: makeActiveWithOneSetDone(),
        actions: { previewFinish: () => results, saveWorkout },
      })

      fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))
      const dialog = screen.getByRole('dialog', { name: 'Workout summary' })
      expect(dialog.querySelectorAll('.res')).toHaveLength(3)
      expect(within(dialog).getByText('Hit it → 125 lb, 5×3+')).toBeTruthy()

      const field = within(dialog).getByLabelText('Next weight for Test Press (Barbell)')
      if (!(field instanceof HTMLInputElement)) throw new Error('not an input')
      expect(field.value).toBe('125')
      fireEvent.change(field, { target: { value: '130' } })

      fireEvent.click(within(dialog).getByRole('button', { name: 'Save workout' }))
      expect(saveWorkout).toHaveBeenCalledWith({ e1: 130, e2: 80, e3: 40 })
    })

    // Deliberate divergence from the reference, whose `finishSave` (256-267)
    // has no guard: saving an empty workout writes a zero-set session AND
    // advances program.last, so an accidentally-started workout silently costs
    // the user their place in the A-B-C-D rotation. Discard is that case.
    it('refuses Finish while nothing is logged, and points at Discard', () => {
      mount({ actions: { previewFinish: () => results } })
      const header = screen.getByRole('button', { name: 'Finish' })
      const bottom = screen.getByRole('button', { name: 'Finish workout' })
      if (!(header instanceof HTMLButtonElement) || !(bottom instanceof HTMLButtonElement)) {
        throw new Error('not buttons')
      }
      expect(header.disabled).toBe(true)
      expect(bottom.disabled).toBe(true)
      expect(screen.getByText(/Nothing logged yet/)).toBeTruthy()
      // Discard stays available — it is the action this state wants.
      expect(screen.getByRole('button', { name: 'Discard workout' })).toBeTruthy()
    })

    it('enables Finish as soon as one set is checked off', () => {
      mount({ active: makeActiveWithOneSetDone(), actions: { previewFinish: () => results } })
      const bottom = screen.getByRole('button', { name: 'Finish workout' })
      if (!(bottom instanceof HTMLButtonElement)) throw new Error('not a button')
      expect(bottom.disabled).toBe(false)
      expect(screen.queryByText(/Nothing logged yet/)).toBeNull()
    })

    it('closes without saving on Back', () => {
      const saveWorkout = vi.fn()
      mount({
        active: makeActiveWithOneSetDone(),
        actions: { previewFinish: () => results, saveWorkout },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(saveWorkout).not.toHaveBeenCalled()
    })
  })

  describe('gym hardware', () => {
    it('requests the wake lock on start and again on every return to visible', async () => {
      const release = vi.fn(async () => undefined)
      const request = vi.fn(async () => ({ release }))
      Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
      try {
        const { unmount } = mount()
        await act(async () => undefined)
        expect(request).toHaveBeenCalledWith('screen')
        // StrictMode mounts effects twice, so count deltas rather than totals.
        const afterMount = request.mock.calls.length
        expect(afterMount).toBeGreaterThanOrEqual(1)

        // Backgrounding the app silently drops the lock and the browser never
        // hands it back — without the re-request the screen starts sleeping
        // between sets (reference line 278).
        await act(async () => {
          document.dispatchEvent(new Event('visibilitychange'))
        })
        expect(request.mock.calls.length).toBe(afterMount + 1)

        unmount()
        await act(async () => undefined)
        // Every sentinel handed out is released: one per re-request, one on
        // unmount. A leaked lock keeps a phone's screen awake after the
        // workout ends.
        expect(release.mock.calls.length).toBe(request.mock.calls.length)
      } finally {
        Reflect.deleteProperty(navigator, 'wakeLock')
      }
    })

    it('survives a browser with no wake lock at all', () => {
      expect(() => mount()).not.toThrow()
    })

    it('unlocks audio on the set-check tap', () => {
      resetAudioForTests()
      const created = vi.fn()
      class FakeAudioContext {
        state = 'running'
        constructor() {
          created()
        }
        createBuffer() {
          return {}
        }
        createBufferSource() {
          return { buffer: null, connect: () => undefined, start: () => undefined }
        }
        destination = {}
      }
      vi.stubGlobal('AudioContext', FakeAudioContext)
      try {
        mount()
        expect(isAudioArmed()).toBe(false)
        const first = document.querySelectorAll('section.card')[0]
        if (!(first instanceof HTMLElement)) throw new Error('no first card')
        fireEvent.click(within(first).getByRole('button', { name: 'Complete set 1' }))
        // Web Audio only ever unlocks inside a user gesture; this tap is the
        // first one that reliably happens in a workout.
        expect(created).toHaveBeenCalledTimes(1)
        expect(isAudioArmed()).toBe(true)
      } finally {
        vi.unstubAllGlobals()
        resetAudioForTests()
      }
    })
  })

  describe('rest timer', () => {
    it('counts down from endsAt and wires the adjust/skip actions', () => {
      const adjustRest = vi.fn()
      const skipRest = vi.fn()
      mount({
        active: makeActive({ rest: { endsAt: Date.now() + 90_000, totalMs: 90_000, chimed: false, lastTickSecond: null } }),
        actions: { adjustRest, skipRest },
      })

      expect(screen.getByRole('timer', { name: 'Rest remaining' }).textContent).toBe('1:30')
      fireEvent.click(screen.getByRole('button', { name: 'Rest 15 seconds less' }))
      fireEvent.click(screen.getByRole('button', { name: 'Rest 15 seconds more' }))
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
      expect(adjustRest.mock.calls).toEqual([[-15], [15]])
      expect(skipRest).toHaveBeenCalledTimes(1)
    })

    it('is absent when no rest is running', () => {
      mount()
      expect(screen.queryByRole('timer', { name: 'Rest remaining' })).toBeNull()
    })

    it('toggles timer sound through updateSettings', () => {
      const updateSettings = vi.fn()
      mount({
        active: makeActive({ rest: { endsAt: Date.now() + 10_000, totalMs: 60_000, chimed: false, lastTickSecond: null } }),
        actions: { updateSettings },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Toggle timer sound' }))
      expect(updateSettings).toHaveBeenCalledWith({ soundEnabled: false })
    })
  })

  describe("couldn't lift it", () => {
    function card(i: number): HTMLElement {
      const el = document.querySelectorAll('section.card')[i]
      if (!(el instanceof HTMLElement)) throw new Error(`no card ${i}`)
      return el
    }

    it('T1 and T2 get the button; T3 does not', () => {
      mount()
      expect(within(card(0)).queryByRole('button', { name: /Couldn't lift/ })).toBeTruthy()
      expect(within(card(1)).queryByRole('button', { name: /Couldn't lift/ })).toBeTruthy()
      expect(within(card(2)).queryByRole('button', { name: /Couldn't lift/ })).toBeNull()
    })

    it('opens an inline panel with each option labelled by scheme and weight, and switches on tap', () => {
      const switchExercise = vi.fn()
      const liftOptions = vi.fn(() => [
        { kind: 'stage' as const, stage: 1 as const, weight: 120 },
        { kind: 'reset' as const, stage: 0 as const, weight: 100 },
      ])
      mount({ actions: { liftOptions, switchExercise } })
      fireEvent.click(within(card(0)).getByRole('button', { name: /Couldn't lift/ }))

      expect(card(0).textContent).toContain('Couldn’t lift 120? Switch today’s sets to:')
      expect(within(card(0)).getByRole('button', { name: 'Next stage · 6×2+ at 120' })).toBeTruthy()
      fireEvent.click(within(card(0)).getByRole('button', { name: 'Reset · 5×3+ at 100' }))
      expect(switchExercise).toHaveBeenCalledWith(0, 'reset')
      expect(within(card(0)).queryByRole('button', { name: /Reset ·/ })).toBeNull()
    })

    it('Cancel closes the panel without switching', () => {
      const switchExercise = vi.fn()
      mount({ actions: { switchExercise, liftOptions: () => [{ kind: 'stage', stage: 1, weight: 80 }] } })
      fireEvent.click(within(card(1)).getByRole('button', { name: /Couldn't lift/ }))
      fireEvent.click(within(card(1)).getByRole('button', { name: 'Cancel' }))
      expect(switchExercise).not.toHaveBeenCalled()
      expect(within(card(1)).queryByRole('button', { name: 'Cancel' })).toBeNull()
    })

    it('a switched exercise shows the note with Undo, and no Couldn’t-lift button', () => {
      const undoSwitch = vi.fn()
      const base = makeActive()
      const [first, ...rest] = base.exercises
      if (first === undefined) throw new Error('fixture bug')
      const switched: ActiveExercise = {
        ...first,
        prescribedWeight: 100,
        switched: { kind: 'reset', from: { prescribedWeight: 120, stage: 0, sets: first.sets } },
      }
      mount({ active: { ...base, exercises: [switched, ...rest] }, actions: { undoSwitch } })
      expect(card(0).textContent).toContain('Reset to 5×3+ at 100 lb (couldn’t lift 120)')
      expect(within(card(0)).queryByRole('button', { name: /Couldn't lift/ })).toBeNull()
      fireEvent.click(within(card(0)).getByRole('button', { name: /Undo switch/ }))
      expect(undoSwitch).toHaveBeenCalledWith(0)
    })
  })
})
