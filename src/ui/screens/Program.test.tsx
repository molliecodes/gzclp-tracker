// @vitest-environment jsdom

/**
 * Program editor tests. The default vitest environment here is node, hence
 * the pragma above.
 *
 * Everything mounts through `renderScreen` — no Dexie, no clock — and
 * asserts on the *actions called*, since the store owns persistence and the
 * debounce. Where a weight is asserted it's an invented round number; nothing
 * in this file comes from `_reference/` (NOTES §2).
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import type { TestStoreOverrides } from '../../state/testStore'
import type { ActiveWorkout, Unit } from '../../types'
import { testExercise } from '../../state/testStore'
import { stageLabel } from '../../engine/schemes'
import { renderScreen } from './screenTestUtils'
import { Program } from './Program'

afterEach(cleanup)

/** Both providers plus StrictMode, shared with the other screen tests. */
function renderProgram(overrides: TestStoreOverrides = {}) {
  return renderScreen(<Program />, overrides)
}

/** No jest-dom in this project, so narrow explicitly rather than cast. */
function asInput(element: HTMLElement): HTMLInputElement {
  if (!(element instanceof HTMLInputElement)) throw new Error('expected an <input>')
  return element
}

function asSelect(element: HTMLElement): HTMLSelectElement {
  if (!(element instanceof HTMLSelectElement)) throw new Error('expected a <select>')
  return element
}

function optionLabels(select: HTMLSelectElement): string[] {
  return Array.from(select.options).map((option) => option.textContent ?? '')
}

describe('Program — the A–D tabs', () => {
  it('lists the selected workout, and switching tab changes the list', () => {
    renderProgram()

    // Workout A is selected first, like the reference's `ptab="A"`.
    expect(screen.getByDisplayValue('Test Squat (Barbell)')).toBeDefined()
    expect(screen.queryByDisplayValue('Test Overhead Press (Barbell)')).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: 'B' }))

    expect(screen.getByDisplayValue('Test Overhead Press (Barbell)')).toBeDefined()
    expect(screen.queryByDisplayValue('Test Squat (Barbell)')).toBeNull()
  })

  it('warns that edits apply next time when that workout is in progress', () => {
    const active: ActiveWorkout = {
      letter: 'B',
      startedAt: 0,
      updatedAt: 0,
      rest: null,
      exercises: [],
    }
    renderProgram({ active })

    // Not while looking at A…
    expect(screen.queryByText(/in progress/)).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'B' }))
    expect(screen.getByText(/Workout B is in progress/)).toBeDefined()
  })
})

describe('Program — editing a row', () => {
  it('calls updateExercise when a weight is edited', () => {
    const updateExercise = vi.fn()
    renderProgram({ actions: { updateExercise } })

    const weight = screen.getAllByLabelText('Next lb')[0]
    if (weight === undefined) throw new Error('no weight field')
    fireEvent.change(asInput(weight), { target: { value: '155' } })

    expect(updateExercise).toHaveBeenCalledWith('A', 0, { weight: 155 })
  })

  it('calls updateExercise when a name is edited', () => {
    const updateExercise = vi.fn()
    renderProgram({ actions: { updateExercise } })

    fireEvent.change(screen.getByDisplayValue('Test Accessory (Machine)'), {
      target: { value: 'Test Accessory (Cable)' },
    })

    expect(updateExercise).toHaveBeenCalledWith('A', 2, { name: 'Test Accessory (Cable)' })
  })

  it('never commits an increment of 0 — a cleared field clamps on blur', () => {
    const updateExercise = vi.fn()
    renderProgram({ actions: { updateExercise } })

    const increment = screen.getAllByLabelText('Add lb')[0]
    if (increment === undefined) throw new Error('no increment field')
    const field = asInput(increment)

    // Clearing the box is allowed while typing, and commits nothing…
    fireEvent.change(field, { target: { value: '' } })
    expect(field.value).toBe('')
    expect(updateExercise).not.toHaveBeenCalled()

    // …and typing a literal 0 commits nothing either (NOTES §5 divergence 5).
    fireEvent.change(field, { target: { value: '0' } })
    expect(updateExercise).not.toHaveBeenCalled()

    // Blur decides what the empty/zero box meant: the smallest real plate.
    fireEvent.change(field, { target: { value: '' } })
    fireEvent.blur(field)
    expect(updateExercise).toHaveBeenCalledWith('A', 0, { increment: 2.5 })
    for (const call of updateExercise.mock.calls) {
      expect(call[2]).not.toEqual({ increment: 0 })
    }
  })

  it('clamps the increment floor to the display unit’s smallest plate', () => {
    const updateExercise = vi.fn()
    renderProgram({
      settings: { unit: 'kg' },
      program: { unit: 'kg' },
      actions: { updateExercise },
    })

    const increment = screen.getAllByLabelText('Add kg')[0]
    if (increment === undefined) throw new Error('no increment field')
    fireEvent.change(asInput(increment), { target: { value: '' } })
    fireEvent.blur(asInput(increment))

    expect(updateExercise).toHaveBeenCalledWith('A', 0, { increment: 1.25 })
  })

  it('offers each tier’s own stages, and none for T3', () => {
    renderProgram()
    const stages = screen.getAllByLabelText('Stage').map(asSelect)
    const [t1, t2, t3] = stages

    if (t1 === undefined || t2 === undefined || t3 === undefined) {
      throw new Error('expected three stage selects')
    }

    expect(t1.disabled).toBe(false)
    expect(optionLabels(t1)).toEqual([stageLabel(1, 0), stageLabel(1, 1), stageLabel(1, 2)])
    expect(optionLabels(t1)).toEqual(['5×3+', '6×2+', '10×1+'])

    expect(t2.disabled).toBe(false)
    expect(optionLabels(t2)).toEqual(['3×10', '3×8', '3×6'])

    // T3's ladder has one rung, so there is nothing to choose.
    expect(t3.disabled).toBe(true)
    expect(optionLabels(t3)).toEqual([stageLabel(3, 0)])
    expect(optionLabels(t3)).toEqual(['3×15+'])
  })

  it('commits a stage change, and resets the stage when the tier changes', () => {
    const updateExercise = vi.fn()
    renderProgram({ actions: { updateExercise } })

    const stage = screen.getAllByLabelText('Stage')[0]
    if (stage === undefined) throw new Error('no stage select')
    fireEvent.change(asSelect(stage), { target: { value: '2' } })
    expect(updateExercise).toHaveBeenCalledWith('A', 0, { stage: 2 })

    const tier = screen.getAllByLabelText('Tier')[0]
    if (tier === undefined) throw new Error('no tier select')
    fireEvent.change(asSelect(tier), { target: { value: '2' } })
    expect(updateExercise).toHaveBeenCalledWith('A', 0, { tier: 2, stage: 0 })
  })
})

describe('Program — delete is a two-tap confirm', () => {
  it('needs two taps, and arming a second row disarms the first', () => {
    const removeExercise = vi.fn()
    renderProgram({ actions: { removeExercise } })

    const firstDelete = screen.getByRole('button', { name: 'Delete Test Squat (Barbell)' })
    fireEvent.click(firstDelete)

    // One tap only arms.
    expect(removeExercise).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Confirm delete Test Squat (Barbell)' }),
    ).toBeDefined()

    // Arming another row disarms the first — one shared token, not a boolean
    // per row (NOTES §6).
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Secondary (Barbell)' }))
    expect(screen.getByRole('button', { name: 'Delete Test Squat (Barbell)' })).toBeDefined()
    expect(
      screen.getByRole('button', { name: 'Confirm delete Test Secondary (Barbell)' }),
    ).toBeDefined()
    expect(removeExercise).not.toHaveBeenCalled()

    // The second tap on the armed row deletes it, and only it.
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm delete Test Secondary (Barbell)' }),
    )
    expect(removeExercise).toHaveBeenCalledTimes(1)
    expect(removeExercise).toHaveBeenCalledWith('A', 1)
  })

  it('any other click disarms', () => {
    const removeExercise = vi.fn()
    renderProgram({ actions: { removeExercise } })

    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Squat (Barbell)' }))
    expect(
      screen.getByRole('button', { name: 'Confirm delete Test Squat (Barbell)' }),
    ).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: '+ Add exercise' }))

    expect(screen.getByRole('button', { name: 'Delete Test Squat (Barbell)' })).toBeDefined()
    expect(removeExercise).not.toHaveBeenCalled()
  })

  it('shares one armed token with "start over"', () => {
    const resetEverything = vi.fn(async () => undefined)
    renderProgram({ actions: { resetEverything } })

    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Squat (Barbell)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start over…' }))

    // Arming the reset disarmed the row…
    expect(screen.getByRole('button', { name: 'Delete Test Squat (Barbell)' })).toBeDefined()
    expect(resetEverything).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /Sure\? Tap to erase everything/ }))
    expect(resetEverything).toHaveBeenCalledTimes(1)
  })
})

describe('Program — reordering', () => {
  it('is a no-op at either end of the list', () => {
    const moveExercise = vi.fn()
    renderProgram({ actions: { moveExercise } })

    fireEvent.click(screen.getByRole('button', { name: 'Move Test Squat (Barbell) up' }))
    fireEvent.click(
      screen.getByRole('button', { name: 'Move Test Accessory (Machine) down' }),
    )

    expect(moveExercise).not.toHaveBeenCalled()
  })

  it('moves a middle row in either direction', () => {
    const moveExercise = vi.fn()
    renderProgram({ actions: { moveExercise } })

    fireEvent.click(screen.getByRole('button', { name: 'Move Test Secondary (Barbell) up' }))
    expect(moveExercise).toHaveBeenCalledWith('A', 1, -1)

    fireEvent.click(screen.getByRole('button', { name: 'Move Test Secondary (Barbell) down' }))
    expect(moveExercise).toHaveBeenCalledWith('A', 1, 1)
  })

  it('adds an exercise to the workout on screen', () => {
    const addExercise = vi.fn()
    renderProgram({ actions: { addExercise } })

    fireEvent.click(screen.getByRole('tab', { name: 'C' }))
    fireEvent.click(screen.getByRole('button', { name: '+ Add exercise' }))

    expect(addExercise).toHaveBeenCalledWith('C')
  })
})

describe('Program — last completed', () => {
  it('calls setLastCompleted and shows what is next', () => {
    const setLastCompleted = vi.fn()
    renderProgram({ actions: { setLastCompleted } })

    // testStore's program has `last: 'A'`.
    expect(screen.getByText('Next up: Workout B')).toBeDefined()

    const select = screen.getByLabelText(/Last workout completed/)
    fireEvent.change(asSelect(select), { target: { value: 'C' } })

    expect(setLastCompleted).toHaveBeenCalledWith('C')
  })

  it('offers a placeholder when nothing has been completed yet', () => {
    renderProgram({ program: { last: null } })
    const select = asSelect(screen.getByLabelText(/Last workout completed/))
    expect(optionLabels(select)).toEqual(['— nothing yet', 'A', 'B', 'C', 'D'])
    expect(screen.getByText('Next up: Workout A')).toBeDefined()
  })
})

describe('Program — settings card', () => {
  it('confirms the unit switch, and cancelling changes nothing', () => {
    const switchUnit = vi.fn(async (_unit: Unit, _regrid: boolean) => undefined)
    renderProgram({ actions: { switchUnit } })

    // No confirm until a different unit is tapped.
    expect(screen.queryByRole('group', { name: 'Switch to kilos' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'kg' }))

    // The reassurance that matters — history is safe — is stated up front,
    // alongside the one thing that does change.
    expect(screen.getByText(/never rewritten/)).toBeDefined()
    expect(screen.getByText(/rounded to the nearest 2.5 kg/)).toBeDefined()

    // Cancelling must not switch anything.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(switchUnit).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'kg' }))
    fireEvent.click(screen.getByRole('button', { name: 'Switch to kilos' }))
    expect(switchUnit).toHaveBeenCalledWith('kg', true)
    expect(switchUnit).toHaveBeenCalledTimes(1)
  })

  // The old "just show kilos" option is gone: holding the program in one unit
  // while the UI read in another meant set-row inputs showed pounds under a
  // kilos header and the plate hint listed plates that weren't on the bar.
  // program.unit === settings.unit is now an invariant, so the editor's labels
  // simply follow the unit in use.
  it('labels the editable weights in the unit in use', () => {
    renderProgram({ settings: { unit: 'kg' }, program: { unit: 'kg' } })
    expect(screen.getAllByLabelText('Next kg').length).toBe(3)
    expect(screen.queryByText(/still stored in/)).toBeNull()
  })

  it('edits the user name and the coach, and toggles the timer sound', () => {
    const updateSettings = vi.fn()
    renderProgram({ actions: { updateSettings } })

    fireEvent.change(asInput(screen.getByLabelText('Your name')), {
      target: { value: 'Ada' },
    })
    expect(updateSettings).toHaveBeenCalledWith({ userName: 'Ada' })

    fireEvent.click(screen.getByRole('button', { name: 'On' }))
    expect(updateSettings).toHaveBeenCalledWith({ soundEnabled: false })

    fireEvent.click(screen.getByRole('radio', { name: 'mint body' }))
    expect(updateSettings).toHaveBeenCalledWith({
      coach: { name: 'Clawd', body: 'mint', band: 'teal' },
    })

    fireEvent.click(screen.getByRole('radio', { name: 'coral headband' }))
    expect(updateSettings).toHaveBeenCalledWith({
      coach: { name: 'Clawd', body: 'clay', band: 'coral' },
    })

    // Clearing the coach's name is allowed while typing…
    fireEvent.change(asInput(screen.getByLabelText('Name')), { target: { value: '' } })
    expect(updateSettings).toHaveBeenCalledWith({
      coach: { name: '', body: 'clay', band: 'teal' },
    })
  })

  it('falls back to a coach name on commit, not per keystroke', () => {
    const updateSettings = vi.fn()
    renderProgram({
      settings: { coach: { name: '', body: 'clay', band: 'teal' } },
      actions: { updateSettings },
    })

    // …but a coach with no name would render an empty greeting, so blur fills
    // one in — the same clamp-on-commit rule the numeric fields follow.
    fireEvent.blur(asInput(screen.getByLabelText('Name')))
    expect(updateSettings).toHaveBeenCalledWith({
      coach: { name: 'Coach Buddy', body: 'clay', band: 'teal' },
    })
  })

  it('previews the coach without the tap-to-celebrate button', () => {
    renderProgram()
    expect(screen.queryByRole('button', { name: /Celebrate with/ })).toBeNull()
  })

  it('plays the test sound without throwing where there is no audio', () => {
    renderProgram()
    expect(() =>
      fireEvent.click(screen.getByRole('button', { name: '▶ Test sound' })),
    ).not.toThrow()
  })
})

describe('Program — empty workout', () => {
  it('says so rather than rendering an empty card', () => {
    renderProgram({
      program: {
        workouts: {
          A: [],
          B: [testExercise({ id: 'b1', name: 'Test Lift B' })],
          C: [],
          D: [],
        },
      },
    })
    expect(screen.getByText('No exercises in workout A yet.')).toBeDefined()
  })
})
