// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import type { WorkoutLetter } from '../../types'
import { Home } from './Home'
import { renderScreen, testSession } from './screenTestUtils'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** Fixed clock, so the greeting, mood and stat tiles are all deterministic. */
const NOW = new Date('2030-06-12T09:30:00').getTime()
const DAY = 24 * 60 * 60 * 1000

describe('Home', () => {
  it('greets with the stored user name and never a hardcoded one', () => {
    renderScreen(<Home now={NOW} />, { settings: { userName: 'Robin' } })

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Good morning, Robin',
    )
    // The reference hardcodes a real person's name at line 374. The negative
    // is the load-bearing half of this test.
    expect(document.body.textContent).not.toContain('Mollie')
  })

  it('uses the time of day for the greeting', () => {
    renderScreen(<Home now={new Date('2030-06-12T19:05:00').getTime()} />, {
      settings: { userName: 'Robin' },
    })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Good evening, Robin',
    )
  })

  it('stat tiles count the session list by window', () => {
    renderScreen(<Home now={NOW} />, {
      sessions: [
        testSession({ startedAt: NOW - 2 * DAY }),
        testSession({ startedAt: NOW - 12 * DAY }),
        testSession({ startedAt: NOW - 100 * DAY }),
      ],
    })

    const tiles = document.querySelectorAll('.stat b')
    expect([...tiles].map((t) => t.textContent)).toEqual(['1', '2', '3'])
  })

  it('shows the mood that the engine computes', () => {
    // Last lift 10 days ago — `moodNow` returns `sleepy` past 4 days.
    renderScreen(<Home now={NOW} />, {
      sessions: [testSession({ startedAt: NOW - 10 * DAY })],
    })

    const pill = document.querySelector('.mood')
    expect(pill?.className).toContain('sleepy')
    expect(pill?.textContent).toBe('10 days since your last lift… zzz')
  })

  it('the up-next card follows program.last', () => {
    renderScreen(<Home now={NOW} />, { program: { last: 'B' } })

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Workout C')
    // T1 and T2 are listed; the single T3 collapses into the accessory line.
    expect(screen.getByText('Test Bench Press (Barbell)')).not.toBeNull()
    expect(screen.getByText('Test Secondary (Barbell)')).not.toBeNull()
    expect(screen.getByText('+ 1 accessory')).not.toBeNull()
    expect(screen.queryByText('Test Accessory (Machine)')).toBeNull()
  })

  it('renders the up-next weights through the display boundary', () => {
    renderScreen(<Home now={NOW} />, {
      settings: { unit: 'kg' },
      program: { unit: 'lb', last: 'A' },
    })

    // 150 lb stored, shown in kg because history and the program keep their
    // own unit (NOTES §4).
    expect(document.body.textContent).toContain('68.04 kg')
  })

  it('hides the resume banner when nothing is in progress', () => {
    renderScreen(<Home now={NOW} />)
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull()
    expect(document.querySelector('.banner')).toBeNull()
  })

  it('shows the resume banner while a workout is active', () => {
    const onResume = vi.fn()
    renderScreen(<Home now={NOW} onResume={onResume} />, {
      active: {
        letter: 'C',
        startedAt: NOW,
        updatedAt: NOW,
        rest: null,
        exercises: [],
      },
    })

    expect(document.querySelector('.banner')?.textContent).toContain(
      'Workout C in progress',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('Start calls startWorkout with the next letter', () => {
    const startWorkout = vi.fn<(letter: WorkoutLetter) => void>()
    const onStarted = vi.fn<(letter: WorkoutLetter) => void>()
    renderScreen(<Home now={NOW} onStarted={onStarted} />, {
      program: { last: 'C' },
      actions: { startWorkout },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Let’s go — start Workout D' }))

    expect(startWorkout.mock.calls).toEqual([['D']])
    expect(onStarted.mock.calls).toEqual([['D']])
  })

  it('needs a second tap to replace a workout that is already running', () => {
    const startWorkout = vi.fn<(letter: WorkoutLetter) => void>()
    renderScreen(<Home now={NOW} />, {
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

    fireEvent.click(
      screen.getByRole('button', { name: 'Start Workout B (replaces current)' }),
    )
    expect(startWorkout.mock.calls).toEqual([])

    fireEvent.click(
      screen.getByRole('button', { name: 'Tap again — current workout will be lost' }),
    )
    expect(startWorkout.mock.calls).toEqual([['B']])
  })

  describe('the one-shot celebrate', () => {
    it('fires once under StrictMode and is not re-fired by a re-render', () => {
      vi.useFakeTimers()
      const { rerender } = renderScreen(<Home now={NOW} celebrate />)

      const coach = () => document.querySelector('.hero-coach')?.className ?? ''
      expect(coach()).toContain('is-celebrating')

      act(() => {
        vi.advanceTimersByTime(900)
      })
      expect(coach()).not.toContain('is-celebrating')

      // The prop is still true — a consumed one-shot must stay consumed.
      rerender(<Home now={NOW} celebrate />)
      expect(coach()).not.toContain('is-celebrating')
    })

    it('does nothing when the flag is not set', () => {
      renderScreen(<Home now={NOW} />)
      expect(document.querySelector('.hero-coach')?.className).not.toContain(
        'is-celebrating',
      )
    })
  })
})
