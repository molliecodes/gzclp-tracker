// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RestTimer as RestTimerState } from '../../types'
import { armAudio, resetAudioForTests } from '../audio'
import { RestTimer } from './RestTimer'

/**
 * A fake AudioContext, because jsdom has none and `audio.ts` deliberately
 * no-ops without one. Counting oscillators is enough to tell a 1-oscillator
 * blip from the 6-oscillator chime.
 */
let oscillators = 0

function fakeAudio() {
  const node = () => ({ connect: (target: unknown) => target })
  return class {
    state = 'running'
    currentTime = 0
    destination = {}
    createBuffer() {
      return {}
    }
    createBufferSource() {
      return { buffer: null, connect: () => undefined, start: () => undefined }
    }
    createGain() {
      return {
        gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined },
        ...node(),
      }
    }
    createOscillator() {
      oscillators += 1
      return {
        type: 'sine',
        frequency: { value: 0 },
        start: () => undefined,
        stop: () => undefined,
        ...node(),
      }
    }
    resume() {
      return Promise.resolve()
    }
  }
}

const vibrate = vi.fn()

function rest(overrides: Partial<RestTimerState> = {}): RestTimerState {
  return {
    endsAt: Date.now() + 90_000,
    totalMs: 90_000,
    chimed: false,
    lastTickSecond: null,
    ...overrides,
  }
}

function mount(state: RestTimerState, soundEnabled = true) {
  const handlers = {
    onAdjust: vi.fn<(deltaSeconds: number) => void>(),
    onSkip: vi.fn<() => void>(),
    onToggleSound: vi.fn<() => void>(),
  }
  // StrictMode on purpose, as `main.tsx` has it: the chimed/tick one-shots are
  // refs behind double-invoked effects, and the dedupe has to hold anyway.
  const view = (s: RestTimerState, sound: boolean) => (
    <StrictMode>
      <RestTimer
        rest={s}
        soundEnabled={sound}
        onAdjust={handlers.onAdjust}
        onSkip={handlers.onSkip}
        onToggleSound={handlers.onToggleSound}
      />
    </StrictMode>
  )
  const result = render(view(state, soundEnabled))
  return {
    ...handlers,
    ...result,
    /** Re-render as the store would after `adjustRest`. */
    update: (next: Partial<RestTimerState>, sound = soundEnabled) =>
      act(() => result.rerender(view({ ...state, ...next }, sound))),
  }
}

describe('RestTimer', () => {
  beforeEach(() => {
    oscillators = 0
    vibrate.mockClear()
    resetAudioForTests()
    vi.stubGlobal('AudioContext', fakeAudio())
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2030-03-01T18:00:00'))
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    resetAudioForTests()
  })

  it('counts down from endsAt and shrinks the progress bar', () => {
    const { container } = mount(rest({ endsAt: Date.now() + 60_000, totalMs: 60_000 }))
    expect(screen.getByRole('timer', { name: 'Rest remaining' }).textContent).toBe('1:00')
    expect(container.querySelector('.bar i')?.getAttribute('style')).toBe('width: 100%;')

    act(() => {
      vi.advanceTimersByTime(30_000)
    })
    expect(screen.getByRole('timer', { name: 'Rest remaining' }).textContent).toBe('0:30')
    expect(container.querySelector('.bar i')?.getAttribute('style')).toBe('width: 50%;')
  })

  it('reads the remaining time from the timestamp, not from elapsed ticks', () => {
    // Stand in for the phone sleeping: the clock jumps forward without the
    // interval ever firing in between.
    const state = rest({ endsAt: Date.now() + 120_000, totalMs: 120_000 })
    mount(state)
    act(() => {
      vi.setSystemTime(Date.now() + 100_000)
      vi.advanceTimersByTime(250)
    })
    expect(screen.getByRole('timer', { name: 'Rest remaining' }).textContent).toBe('0:20')
  })

  it('calls the right action for each control', () => {
    const { onAdjust, onSkip, onToggleSound } = mount(rest())
    fireEvent.click(screen.getByRole('button', { name: 'Rest 15 seconds less' }))
    expect(onAdjust).toHaveBeenLastCalledWith(-15)
    fireEvent.click(screen.getByRole('button', { name: 'Rest 15 seconds more' }))
    expect(onAdjust).toHaveBeenLastCalledWith(15)
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onSkip).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Toggle timer sound' }))
    expect(onToggleSound).toHaveBeenCalledTimes(1)
  })

  it('dims the sound button when muted', () => {
    const { container } = mount(rest(), false)
    const button = screen.getByRole('button', { name: 'Toggle timer sound' })
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelector('button.muted')).toBeTruthy()
  })

  it('switches to the Go! state at zero and auto-dismisses after 20s', () => {
    const { container } = mount(rest({ endsAt: Date.now() + 1000, totalMs: 60_000 }))
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(container.querySelector('.rest')?.classList.contains('over')).toBe(true)
    expect(screen.getByText('Go! Next set')).toBeTruthy()
    expect(screen.getByRole('timer', { name: 'Rest remaining' }).textContent).toBe('0:00')

    act(() => {
      vi.advanceTimersByTime(19_000)
    })
    expect(container.querySelector('.rest')).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(container.querySelector('.rest')).toBeNull()
  })

  it('ticks once per second for the last three, then chimes exactly once', () => {
    armAudio()
    mount(rest({ endsAt: Date.now() + 3000, totalMs: 60_000 }))
    // One oscillator per blip: 3, 2 and 1 seconds remaining.
    expect(oscillators).toBe(1)
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(oscillators).toBe(3)

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    // The chime is six oscillators (three notes, each with a quiet octave).
    expect(oscillators).toBe(9)
    expect(vibrate).toHaveBeenCalledTimes(1)

    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(oscillators).toBe(9)
    expect(vibrate).toHaveBeenCalledTimes(1)
  })

  it('stays silent while the tab is hidden, and when muted', () => {
    armAudio()
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    mount(rest({ endsAt: Date.now() + 3000, totalMs: 60_000 }))
    act(() => {
      vi.advanceTimersByTime(2500)
    })
    expect(oscillators).toBe(0)
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })

    cleanup()
    oscillators = 0
    vibrate.mockClear()
    mount(rest({ endsAt: Date.now() + 500, totalMs: 60_000 }), false)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    // Muted silences the chime but never the haptics (reference `beep`, 276).
    expect(oscillators).toBe(0)
    expect(vibrate).toHaveBeenCalledTimes(1)
  })

  it('+15 re-arms the chime and −15 does not', () => {
    armAudio()
    const state = rest({ endsAt: Date.now() + 500, totalMs: 60_000 })
    const timer = mount(state)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(vibrate).toHaveBeenCalledTimes(1)

    // −15 from an expired timer: same total, earlier deadline. Still over,
    // and the chime must not fire a second time (reference 519).
    timer.update({ endsAt: state.endsAt - 15_000 })
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(vibrate).toHaveBeenCalledTimes(1)

    // +15 adds to both the deadline and the total, which clears the flags, so
    // the next time it runs out it chimes again (reference 520).
    timer.update({ endsAt: Date.now() + 15_000, totalMs: state.totalMs + 15_000 })
    act(() => {
      vi.advanceTimersByTime(16_000)
    })
    expect(vibrate).toHaveBeenCalledTimes(2)
  })
})
