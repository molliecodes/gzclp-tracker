// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ActiveSet, Unit } from '../../types'
import { DisplayProvider } from '../display'
import { SetRow } from './SetRow'

function testSet(overrides: Partial<ActiveSet> = {}): ActiveSet {
  return {
    id: 's1',
    prescribedWeight: 100,
    targetReps: 10,
    weight: '100',
    reps: '',
    isAmrap: false,
    isPrescribed: true,
    done: false,
    ...overrides,
  }
}

interface Options {
  set?: Partial<ActiveSet>
  index?: number
  previous?: { weight: number; reps: number }
  unit?: Unit
  programUnit?: Unit
}

function mount(options: Options = {}) {
  const onToggle = vi.fn()
  const onEdit = vi.fn()
  const unit = options.unit ?? 'lb'
  const view = (set: ActiveSet) => (
    <DisplayProvider unit={unit} programUnit={options.programUnit ?? 'lb'}>
      <SetRow
        set={set}
        index={options.index ?? 0}
        previous={options.previous}
        onToggle={onToggle}
        onEdit={onEdit}
      />
    </DisplayProvider>
  )
  const result = render(view(testSet(options.set)))
  return {
    onToggle,
    onEdit,
    /** Re-render with a changed set, as a store update would. */
    update: (overrides: Partial<ActiveSet>) =>
      result.rerender(view(testSet({ ...options.set, ...overrides }))),
    ...result,
  }
}

afterEach(cleanup)

describe('SetRow', () => {
  it('numbers prescribed sets and bullets added ones', () => {
    const { container, unmount } = mount({ index: 2 })
    expect(container.querySelector('.sn')?.textContent).toBe('3')
    unmount()
    const added = mount({ index: 3, set: { isPrescribed: false } })
    expect(added.container.querySelector('.sn')?.textContent).toBe('•')
  })

  it('marks an AMRAP set and puts a + on its rep placeholder', () => {
    const { container } = mount({ set: { isAmrap: true, targetReps: 15 } })
    expect(container.querySelector('.sn')?.classList.contains('am')).toBe(true)
    expect(screen.getByLabelText('Reps set 1').getAttribute('placeholder')).toBe('15+')
  })

  it('shows the previous set in the display unit, or an em dash', () => {
    const { container, unmount } = mount({ previous: { weight: 95, reps: 8 } })
    expect(container.querySelector('.prev')?.textContent).toBe('95×8')
    unmount()
    const blank = mount()
    expect(blank.container.querySelector('.prev')?.textContent).toBe('—')
    blank.unmount()
    // Stored in lb, read in kg: 95 lb is 43.09 kg. The number has no unit
    // label of its own — the column header carries it.
    const metric = mount({ previous: { weight: 95, reps: 8 }, unit: 'kg', programUnit: 'lb' })
    expect(metric.container.querySelector('.prev')?.textContent).toBe('43.09×8')
  })

  it('reports edits per field and toggles on the check button', () => {
    const { onEdit, onToggle } = mount()
    fireEvent.change(screen.getByLabelText('Weight set 1'), { target: { value: '105' } })
    fireEvent.change(screen.getByLabelText('Reps set 1'), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Complete set 1' }))
    expect(onEdit.mock.calls).toEqual([
      ['weight', '105'],
      ['reps', '9'],
    ])
    expect(onToggle).toHaveBeenCalledTimes(1)
  })

  it('keeps the typed text when the set re-renders unchanged', () => {
    const { update } = mount({ set: { weight: '' } })
    const field = screen.getByLabelText('Weight set 1')
    if (!(field instanceof HTMLInputElement)) throw new Error('not an input')
    fireEvent.change(field, { target: { value: '12' } })
    // The store is inert here, so a controlled input would snap back to ''.
    update({ weight: '' })
    expect(field.value).toBe('12')
  })

  it('picks up the weight that toggleSet fills in from the prescription', () => {
    // Reference line 516: checking a set with a blank field writes the
    // prescribed weight into it. The inputs are uncontrolled, so the only way
    // that becomes visible is the key changing with `done` — which is what
    // this pins.
    const { update, container } = mount({ set: { weight: '', reps: '' } })
    update({ weight: '100', reps: '10', done: true })
    expect(container.querySelector('.srow')?.classList.contains('done')).toBe(true)
    const field = screen.getByLabelText('Weight set 1')
    if (!(field instanceof HTMLInputElement)) throw new Error('not an input')
    expect(field.value).toBe('100')
  })
})
