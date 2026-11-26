// @vitest-environment jsdom

/**
 * First-run setup tests. The default vitest environment is node, hence the
 * pragma.
 *
 * The load-bearing one is "never renders a pre-filled starting weight": it
 * walks every starting-weight input on the screen and asserts the field is
 * empty and its placeholder holds no digits, so dropping a "typical" number
 * into a `value` later fails here instead of shipping one real person's
 * working weights (NOTES §2).
 *
 * Every number typed below is invented.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AppStore, SetupInput } from '../../state/contract'
import { StoreProvider } from '../../state/store'
import { makeTestStore } from '../../state/testStore'
import { buildProgramFromTemplate } from '../../state/programBuilders'
import { Setup } from './Setup'

afterEach(cleanup)

function renderSetup(store: AppStore) {
  return render(
    <StoreProvider value={store}>
      <Setup />
    </StoreProvider>,
  )
}

function asInput(element: Element): HTMLInputElement {
  if (!(element instanceof HTMLInputElement)) throw new Error('expected an <input>')
  return element
}

function startingWeightInputs(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll('[data-starting-weight]')).map(asInput)
}

/** name → units → the template's starting-weight step. */
function walkToTemplate(name = 'Ada'): void {
  fireEvent.change(asInput(screen.getByLabelText(/What should we call you/)), {
    target: { value: name },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(screen.getByRole('button', { name: 'Use the template' }))
}

describe('Setup — the steps', () => {
  it('will not move past the name step without a name', () => {
    renderSetup(makeTestStore({ status: 'setup' }))

    const next = screen.getByRole('button', { name: 'Next' })
    expect(next.getAttribute('disabled')).not.toBeNull()

    fireEvent.change(asInput(screen.getByLabelText(/What should we call you/)), {
      target: { value: 'Ada' },
    })
    expect(next.getAttribute('disabled')).toBeNull()
  })

  it('offers both units, and both ways to build a program', () => {
    renderSetup(makeTestStore({ status: 'setup' }))
    fireEvent.change(asInput(screen.getByLabelText(/What should we call you/)), {
      target: { value: 'Ada' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))

    expect(screen.getByRole('button', { name: 'pounds (lb)' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'kilos (kg)' })).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('button', { name: 'Use the template' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Import CSVs' })).toBeDefined()
  })
})

describe('Setup — the template path', () => {
  it('never renders a pre-filled starting weight', () => {
    renderSetup(makeTestStore({ status: 'setup' }))
    walkToTemplate()

    const fields = startingWeightInputs()
    expect(fields.length).toBeGreaterThan(0)

    for (const field of fields) {
      // Nothing in the field, and nothing waiting in a value attribute —
      // React mirrors a controlled input's value into the attribute, so an
      // empty string there is the strongest claim available.
      expect(field.value).toBe('')
      expect(field.getAttribute('value') ?? '').toBe('')
      // …and no example number smuggled into the placeholder either.
      expect(field.placeholder).not.toMatch(/\d/)
    }
  })

  it('will not finish until every T1 and T2 weight is entered', () => {
    const completeSetup = vi.fn(async (_input: SetupInput) => undefined)
    renderSetup(makeTestStore({ status: 'setup', actions: { completeSetup } }))
    walkToTemplate()

    const fields = startingWeightInputs()
    const finish = screen.getByRole('button', { name: /weights entered/ })
    expect(finish.getAttribute('disabled')).not.toBeNull()

    // Filling all but one is still not enough.
    fields.slice(1).forEach((field, i) => {
      fireEvent.change(field, { target: { value: String(60 + i * 10) } })
    })
    expect(
      screen.getByRole('button', { name: /weights entered/ }).getAttribute('disabled'),
    ).not.toBeNull()
    expect(completeSetup).not.toHaveBeenCalled()
  })

  it('calls completeSetup with the weights the user entered', async () => {
    const completeSetup = vi.fn(async (_input: SetupInput) => undefined)
    renderSetup(makeTestStore({ status: 'setup', actions: { completeSetup } }))
    walkToTemplate('Ada')

    const fields = startingWeightInputs()
    const typed = fields.map((field, i) => {
      const value = 70 + i * 5
      fireEvent.change(field, { target: { value: String(value) } })
      return value
    })

    fireEvent.click(screen.getByRole('button', { name: 'Start lifting' }))
    await waitFor(() => expect(completeSetup).toHaveBeenCalledTimes(1))

    const input = completeSetup.mock.calls[0]?.[0]
    if (input === undefined) throw new Error('completeSetup called without an input')

    expect(input.userName).toBe('Ada')
    expect(input.unit).toBe('lb')
    if (input.choice.kind !== 'template') throw new Error('expected the template choice')
    expect(input.choice.weights.map((w) => w.weight)).toEqual(typed)
    // One entry per T1/T2 slot, each tagged with its workout letter.
    expect(input.choice.weights.length).toBe(fields.length)
    for (const entry of input.choice.weights) {
      expect(['A', 'B', 'C', 'D']).toContain(entry.letter)
      expect(entry.exerciseId).not.toBe('')
    }

    // The join key matters more than its shape: `buildProgramFromTemplate`
    // matches on (letter, exerciseId) and silently starts a lift at 0 when
    // the key misses, so this drives the real builder and checks every
    // weight landed on a lift rather than being dropped.
    const program = buildProgramFromTemplate(input.unit, input.choice.weights)
    const built: number[] = []
    for (const letter of ['A', 'B', 'C', 'D'] as const) {
      for (const exercise of program.workouts[letter]) {
        if (exercise.tier !== 3) built.push(exercise.weight)
      }
    }
    expect(built).toEqual(typed)
  })

  it('carries the chosen unit through to completeSetup', async () => {
    const completeSetup = vi.fn(async (_input: SetupInput) => undefined)
    renderSetup(makeTestStore({ status: 'setup', actions: { completeSetup } }))

    fireEvent.change(asInput(screen.getByLabelText(/What should we call you/)), {
      target: { value: 'Ada' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'kilos (kg)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Use the template' }))

    // The weight fields are labelled in the unit just chosen.
    expect(screen.getAllByLabelText(/Starting weight/).length).toBeGreaterThan(0)
    startingWeightInputs().forEach((field, i) => {
      fireEvent.change(field, { target: { value: String(40 + i * 5) } })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Start lifting' }))
    await waitFor(() => expect(completeSetup).toHaveBeenCalledTimes(1))
    const input = completeSetup.mock.calls[0]?.[0]
    expect(input?.unit).toBe('kg')
  })
})

describe('Setup — the import path', () => {
  function walkToImport(): void {
    fireEvent.change(asInput(screen.getByLabelText(/What should we call you/)), {
      target: { value: 'Ada' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Import CSVs' }))
  }

  function csvFile(name: string, text: string): File {
    return new File([text], name, { type: 'text/csv' })
  }

  it('imports the picked file and surfaces the summary', async () => {
    const importWorkoutsCsv = vi.fn(async (_text: string) => ({ imported: 7, skipped: 3 }))
    const completeSetup = vi.fn(async (_input: SetupInput) => undefined)
    renderSetup(
      makeTestStore({ status: 'setup', actions: { importWorkoutsCsv, completeSetup } }),
    )
    walkToImport()

    const text = 'title,start_time\nTest Workout,1 Jan 2030, 09:00\n'
    fireEvent.change(asInput(screen.getByLabelText(/Hevy workout export/)), {
      target: { files: [csvFile('history.csv', text)] },
    })

    await waitFor(() => expect(importWorkoutsCsv).toHaveBeenCalledTimes(1))
    expect(importWorkoutsCsv).toHaveBeenCalledWith(text)
    expect(await screen.findByText(/imported 7/)).toBeDefined()
    expect(screen.getByText(/skipped 3/)).toBeDefined()

    // Finishing hands the same CSV to completeSetup; import is an idempotent
    // upsert on deterministic ids, so re-applying it costs nothing (NOTES §7).
    fireEvent.click(screen.getByRole('button', { name: 'Start lifting' }))
    await waitFor(() => expect(completeSetup).toHaveBeenCalledTimes(1))
    const input = completeSetup.mock.calls[0]?.[0]
    if (input?.choice.kind !== 'import') throw new Error('expected the import choice')
    expect(input.choice.workoutsCsv).toBe(text)
    expect(input.choice.programCsv).toBeUndefined()
  })

  it('imports a program CSV on its own', async () => {
    const importProgramCsv = vi.fn(async (_text: string) => ({ imported: 23, skipped: 1 }))
    renderSetup(makeTestStore({ status: 'setup', actions: { importProgramCsv } }))
    walkToImport()

    fireEvent.change(asInput(screen.getByLabelText(/Program export/)), {
      target: { files: [csvFile('program.csv', 'workout,order,exercise\n')] },
    })

    await waitFor(() => expect(importProgramCsv).toHaveBeenCalledTimes(1))
    expect(await screen.findByText(/Program: imported 23/)).toBeDefined()
    expect(
      screen.getByRole('button', { name: 'Start lifting' }).getAttribute('disabled'),
    ).toBeNull()
  })

  it('offers the template when an import finds nothing', async () => {
    const importWorkoutsCsv = vi.fn(async (_text: string) => ({ imported: 0, skipped: 12 }))
    renderSetup(makeTestStore({ status: 'setup', actions: { importWorkoutsCsv } }))
    walkToImport()

    fireEvent.change(asInput(screen.getByLabelText(/Hevy workout export/)), {
      target: { files: [csvFile('empty.csv', 'nothing,usable\n')] },
    })

    expect(await screen.findByText(/nothing in that file could be used/)).toBeDefined()
    // Finishing with an empty import would leave the user with no program.
    expect(
      screen.getByRole('button', { name: 'Start lifting' }).getAttribute('disabled'),
    ).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Use the template instead' }))
    expect(startingWeightInputs().length).toBeGreaterThan(0)
  })

  it('surfaces a read error instead of failing silently', async () => {
    const importWorkoutsCsv = vi.fn(async (_text: string) => {
      throw new Error('could not parse')
    })
    renderSetup(makeTestStore({ status: 'setup', actions: { importWorkoutsCsv } }))
    walkToImport()

    fireEvent.change(asInput(screen.getByLabelText(/Hevy workout export/)), {
      target: { files: [csvFile('broken.csv', 'x')] },
    })

    expect(await screen.findByText(/could not parse/)).toBeDefined()
  })
})
