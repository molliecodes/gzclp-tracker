// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ElapsedClock } from './ElapsedClock'

describe('ElapsedClock', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2030-03-01T18:00:00'))
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('renders the elapsed time and advances on its own', () => {
    render(<ElapsedClock startedAt={Date.now()} />)
    const clock = screen.getByRole('timer', { name: 'Elapsed time' })
    expect(clock.textContent).toBe('0:00')

    act(() => {
      vi.advanceTimersByTime(65_000)
    })
    expect(clock.textContent).toBe('1:05')
  })

  it('stops its interval when unmounted', () => {
    const { unmount } = render(<ElapsedClock startedAt={Date.now()} />)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
