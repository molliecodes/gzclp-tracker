// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EvaluateResult, Unit } from '../../types'
import { makeTestStore } from '../../state/testStore'
import { StoreProvider } from '../../state/store'
import { DisplayProvider } from '../display'
import { FinishSheet } from './FinishSheet'

const results: EvaluateResult[] = [
  {
    exerciseId: 'a1',
    name: 'Test Press (Barbell)',
    tier: 1,
    nextWeight: 130,
    nextStage: 0,
    nextBase: undefined,
    outcome: 'hit',
    message: 'Hit it → 130 lb, 5×3+',
  },
  {
    exerciseId: 'a2',
    name: 'Test Row (Barbell)',
    tier: 2,
    nextWeight: 90,
    nextStage: 1,
    nextBase: 90,
    outcome: 'miss',
    message: 'Missed → 3×8 at 90 lb',
  },
  {
    exerciseId: 'a3',
    name: 'Test Curl (Dumbbell)',
    tier: 3,
    nextWeight: 25,
    nextStage: 0,
    nextBase: undefined,
    outcome: 'hold',
    message: 'Stay at 25 lb until last set hits 25',
  },
]

function mount(units: { unit?: Unit; programUnit?: Unit } = {}) {
  const onSave = vi.fn()
  const onBack = vi.fn()
  const programUnit = units.programUnit ?? 'lb'
  const store = makeTestStore({ program: { unit: programUnit } })
  const result = render(
    <StoreProvider value={store}>
      <DisplayProvider unit={units.unit ?? 'lb'} programUnit={programUnit}>
        <FinishSheet
          letter="B"
          startedAt={Date.now() - 2_700_000}
          results={results}
          onBack={onBack}
          onSave={onSave}
        />
      </DisplayProvider>
    </StoreProvider>,
  )
  return { onSave, onBack, ...result }
}

function dialog() {
  return screen.getByRole('dialog', { name: 'Workout summary' })
}

afterEach(cleanup)

describe('FinishSheet', () => {
  it('renders a heading with the letter and duration, and one row per exercise', () => {
    mount()
    // `mmss` ceils, so a 45-minute workout reads 45:00 or 45:01.
    expect(dialog().querySelector('h2')?.textContent).toMatch(/^Workout B done · 45:0[01]$/)
    expect(dialog().querySelectorAll('.res')).toHaveLength(3)
    for (const r of results) {
      expect(within(dialog()).getByText(r.message)).toBeTruthy()
      expect(within(dialog()).getByText(r.name)).toBeTruthy()
    }
  })

  it('colours the outcome: hit, miss, and neither for a hold', () => {
    mount()
    const rows = Array.from(dialog().querySelectorAll('.res'))
    const classes = rows.map((row) => row.querySelector('.r')?.className)
    expect(classes).toEqual(['r hit', 'r miss', 'r'])
    expect(rows[0]?.querySelector('.tag')?.className).toBe('tag t1')
  })

  it('passes every next weight through on save, with the edited one changed', () => {
    const { onSave } = mount()
    const field = within(dialog()).getByLabelText('Next weight for Test Row (Barbell)')
    expect(field).toHaveProperty('value', '90')
    fireEvent.change(field, { target: { value: '95' } })
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save workout' }))
    expect(onSave).toHaveBeenCalledWith({ a1: 130, a2: 95, a3: 25 })
  })

  it('falls back to the engine weight when a field is cleared or junk', () => {
    const { onSave } = mount()
    fireEvent.change(within(dialog()).getByLabelText('Next weight for Test Press (Barbell)'), {
      target: { value: '' },
    })
    fireEvent.change(within(dialog()).getByLabelText('Next weight for Test Row (Barbell)'), {
      target: { value: 'abc' },
    })
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save workout' }))
    // A blank field must never write 0 into the program's next weight.
    expect(onSave).toHaveBeenCalledWith({ a1: 130, a2: 90, a3: 25 })
  })

  it('shows weights in the display unit and saves them back in the program unit', () => {
    const { onSave } = mount({ unit: 'kg', programUnit: 'lb' })
    const row = dialog().querySelectorAll('.res')[0]
    if (!(row instanceof HTMLElement)) throw new Error('no row')
    expect(within(row).getByText('Next kg')).toBeTruthy()
    const field = within(row).getByLabelText('Next weight for Test Press (Barbell)')
    if (!(field instanceof HTMLInputElement)) throw new Error('not an input')
    // 130 lb shown as kg.
    expect(field.value).toBe('58.97')

    fireEvent.change(field, { target: { value: '60' } })
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save workout' }))
    const saved = onSave.mock.calls[0]?.[0] as Record<string, number> | undefined
    expect(saved).toBeDefined()
    // 60 kg back into the lb the program stores.
    expect(saved?.['a1']).toBeCloseTo(132.28, 2)
    expect(saved?.['a2']).toBe(90)
  })

  it('calls back without saving on Back', () => {
    const { onSave, onBack } = mount()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Back' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(onSave).not.toHaveBeenCalled()
  })
})
