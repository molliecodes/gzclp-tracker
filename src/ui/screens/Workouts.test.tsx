// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import type { WorkoutLetter } from '../../types'
import { Workouts } from './Workouts'
import { renderScreen } from './screenTestUtils'

afterEach(cleanup)

const NOW = new Date('2030-06-12T09:30:00').getTime()

describe('Workouts', () => {
  it('heads with the next workout and the last one completed', () => {
    renderScreen(<Workouts />, {
      program: { last: 'B', lastDate: '2030-06-10T18:04' },
    })

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Next up: Workout C',
    )
    expect(document.querySelector('.top .mut')?.textContent).toContain(
      'Last: Workout B',
    )
  })

  it('says so when nothing has been logged', () => {
    renderScreen(<Workouts />, { program: { last: null, lastDate: null } })
    expect(document.querySelector('.top .mut')?.textContent).toBe('No workouts yet')
  })

  it('lists every exercise of the next workout, accessories included', () => {
    renderScreen(<Workouts />, { program: { last: 'A' } })

    const rows = document.querySelectorAll('.card.next .plan li')
    expect([...rows].map((li) => li.querySelector('span:nth-child(2)')?.textContent)).toEqual([
      'Test Overhead Press (Barbell)',
      'Test Secondary (Barbell)',
      'Test Accessory (Machine)',
    ])
    // Tier pills are coloured here, unlike Home's plain white pills.
    expect(document.querySelector('.card.next .plan .tag')?.className).toBe('tag t1')
  })

  it('shows the other three workouts as their own cards', () => {
    renderScreen(<Workouts />, { program: { last: 'A' } })

    const minis = document.querySelectorAll('.card.mini')
    expect([...minis].map((c) => c.querySelector('h3')?.textContent)).toEqual([
      'Workout A',
      'Workout C',
      'Workout D',
    ])
    expect(screen.getAllByRole('button', { name: 'Start' })).toHaveLength(3)
  })

  it('labels the card in the display unit and converts the weights', () => {
    renderScreen(<Workouts />, {
      settings: { unit: 'kg' },
      program: { unit: 'lb', last: 'A' },
    })

    expect(document.querySelector('.card.next .mut')?.textContent).toBe(
      'Weights in kg · stage shown beside each',
    )
    expect(document.body.textContent).toContain('68.04 kg')
  })

  it('Start on the next card calls startWorkout with the next letter', () => {
    const startWorkout = vi.fn<(letter: WorkoutLetter) => void>()
    const onStarted = vi.fn<(letter: WorkoutLetter) => void>()
    renderScreen(<Workouts onStarted={onStarted} />, {
      program: { last: 'D' },
      actions: { startWorkout },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Start Workout A' }))

    expect(startWorkout.mock.calls).toEqual([['A']])
    expect(onStarted.mock.calls).toEqual([['A']])
  })

  it('Start on a smaller card starts that letter', () => {
    const startWorkout = vi.fn<(letter: WorkoutLetter) => void>()
    renderScreen(<Workouts />, { program: { last: 'A' }, actions: { startWorkout } })

    // Cards are A, C, D once B is next; the middle one is Workout C.
    const buttons = screen.getAllByRole('button', { name: 'Start' })
    const second = buttons[1]
    expect(second).toBeDefined()
    if (second === undefined) return
    fireEvent.click(second)

    expect(startWorkout.mock.calls).toEqual([['C']])
  })

  it('arms one Start at a time when a workout is already running', () => {
    const startWorkout = vi.fn<(letter: WorkoutLetter) => void>()
    renderScreen(<Workouts />, {
      program: { last: 'A' },
      active: {
        letter: 'A',
        startedAt: NOW,
        updatedAt: NOW,
        rest: null,
        exercises: [],
      },
      actions: { startWorkout },
    })

    const armed = () =>
      screen.queryAllByRole('button', {
        name: 'Tap again — current workout will be lost',
      })

    fireEvent.click(screen.getAllByRole('button', { name: 'Start' })[0] as HTMLElement)
    expect(armed()).toHaveLength(1)
    expect(startWorkout.mock.calls).toEqual([])

    // Arming a different card must disarm the first (NOTES §6: one armed
    // token per screen, not one boolean per button).
    fireEvent.click(screen.getAllByRole('button', { name: 'Start' })[0] as HTMLElement)
    expect(armed()).toHaveLength(1)

    // And tapping anything that isn't an arming control disarms everything
    // (reference line 505).
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    expect(armed()).toHaveLength(0)

    fireEvent.click(screen.getAllByRole('button', { name: 'Start' })[0] as HTMLElement)
    fireEvent.click(armed()[0] as HTMLElement)
    expect(startWorkout).toHaveBeenCalledTimes(1)
  })

  it('shows the resume banner only while a workout is active', () => {
    const onResume = vi.fn()
    const { unmount } = renderScreen(<Workouts onResume={onResume} />)
    expect(document.querySelector('.banner')).toBeNull()
    unmount()

    renderScreen(<Workouts onResume={onResume} />, {
      active: {
        letter: 'D',
        startedAt: NOW,
        updatedAt: NOW,
        rest: null,
        exercises: [],
      },
    })
    expect(document.querySelector('.banner')?.textContent).toContain(
      'Workout D in progress',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    expect(onResume).toHaveBeenCalledTimes(1)
  })
})
