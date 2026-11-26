// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { Chart, type ChartSeries } from './Chart'

/**
 * jsdom reports every element as 0×0 and ships no `ResizeObserver`, which is
 * exactly the situation the reference's size gate exists for (line 422). These
 * tests drive the real production path: mount unsized, then make the element
 * measurable and fire the observer.
 */
const observers: Array<() => void> = []

class FakeResizeObserver {
  constructor(callback: () => void) {
    observers.push(callback)
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

function size(width: number, height: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width,
    height,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: width,
    bottom: height,
    toJSON: () => ({}),
  })
}

/** Everything a ResizeObserver callback would do in a real browser. */
function resizeTo(width: number, height: number) {
  size(width, height)
  act(() => {
    for (const callback of observers) callback()
  })
}

afterEach(() => {
  cleanup()
  observers.length = 0
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const DAY = 24 * 60 * 60 * 1000
const T0 = new Date('2030-04-01T18:00:00').getTime()

function squatSeries(): ChartSeries[] {
  return [
    {
      key: 'A',
      tier: 1,
      points: [
        { t: T0, v: 140, title: 'Mon, Apr 1: 140 lb' },
        { t: T0 + 7 * DAY, v: 145, title: 'Mon, Apr 8: 145 lb' },
        { t: T0 + 14 * DAY, v: 150, title: 'Mon, Apr 15: 150 lb' },
      ],
    },
    {
      key: 'C',
      tier: 2,
      points: [
        { t: T0 + 3 * DAY, v: 120, title: 'Thu, Apr 4: 120 lb' },
        { t: T0 + 10 * DAY, v: 125, title: 'Thu, Apr 11: 125 lb' },
      ],
    },
  ]
}

describe('Chart', () => {
  it('renders its container, and nothing inside it, at zero size', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    const { container } = render(<Chart series={squatSeries()} label="Squat" />)

    // The container must exist even unsized: with no element in the tree there
    // would be nothing for the observer to watch and no route to a drawn
    // chart (reference 422 + 463).
    expect(container.querySelector('.fig')).not.toBeNull()
    expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe('Squat')
    expect(container.querySelectorAll('polyline')).toHaveLength(0)
    expect(container.querySelectorAll('circle')).toHaveLength(0)
  })

  it('draws once the container reports a size', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    const { container } = render(<Chart series={squatSeries()} label="Squat" />)
    expect(container.querySelectorAll('polyline')).toHaveLength(0)

    resizeTo(600, 260)

    // One polyline per workout letter, coloured by that letter's tier.
    const lines = [...container.querySelectorAll('polyline')]
    expect(lines).toHaveLength(2)
    expect(lines.map((l) => l.getAttribute('stroke'))).toEqual([
      'var(--t1)',
      'var(--t2)',
    ])
    expect(lines[0]?.getAttribute('points')?.split(' ')).toHaveLength(3)

    // Every point gets an accessible title.
    const dots = [...container.querySelectorAll('circle')]
    expect(dots).toHaveLength(5)
    expect(dots.map((d) => d.querySelector('title')?.textContent)).toContain(
      'Mon, Apr 15: 150 lb',
    )

    // A y-axis on a round step, and date ticks.
    const axis = [...container.querySelectorAll('text')].map((t) => t.textContent)
    expect(axis).toContain('120')
    expect(axis).toContain('160')
    expect(axis.length).toBeGreaterThan(5)
  })

  it('works without a ResizeObserver, via the window resize fallback', () => {
    const { container } = render(<Chart series={squatSeries()} label="Squat" />)
    expect(container.querySelectorAll('polyline')).toHaveLength(0)

    size(480, 260)
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })

    expect(container.querySelectorAll('polyline')).toHaveLength(2)
  })

  it('redraws when the series changes', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    const { container, rerender } = render(
      <Chart series={squatSeries()} label="Squat" />,
    )
    resizeTo(600, 260)
    const before = container.querySelector('polyline')?.getAttribute('points')

    rerender(
      <Chart
        series={[
          {
            key: 'B',
            tier: 3,
            points: [
              { t: T0, v: 40, title: 'Mon, Apr 1: 40 lb' },
              { t: T0 + DAY, v: 45, title: 'Tue, Apr 2: 45 lb' },
            ],
          },
        ]}
        label="Curl"
      />,
    )

    const lines = [...container.querySelectorAll('polyline')]
    expect(lines).toHaveLength(1)
    expect(lines[0]?.getAttribute('stroke')).toBe('var(--t3)')
    expect(lines[0]?.getAttribute('points')).not.toBe(before)
    expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe('Curl')
  })

  it('redraws at the new width when the container resizes', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    const { container } = render(<Chart series={squatSeries()} label="Squat" />)

    resizeTo(390, 260)
    const narrow = container.querySelector('polyline')?.getAttribute('points')
    // Narrow viewports get three date ticks instead of five (reference 429).
    const narrowTicks = container.querySelectorAll('text').length

    resizeTo(900, 260)
    expect(container.querySelector('polyline')?.getAttribute('points')).not.toBe(
      narrow,
    )
    expect(container.querySelectorAll('text').length).toBe(narrowTicks + 2)
  })

  it('says so when the selected exercise has no history', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    const { container } = render(<Chart series={[]} label="Nothing" />)
    resizeTo(600, 260)

    expect(container.textContent).toContain('No data yet')
    expect(container.querySelectorAll('polyline')).toHaveLength(0)
  })

  it('survives a single-session series, which has no x range', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    const { container } = render(
      <Chart
        series={[{ key: 'A', tier: 1, points: [{ t: T0, v: 95, title: 'one' }] }]}
        label="Squat"
      />,
    )
    resizeTo(600, 260)

    const dot = container.querySelector('circle')
    expect(dot).not.toBeNull()
    expect(Number(dot?.getAttribute('cx'))).toBeGreaterThan(0)
    expect(Number(dot?.getAttribute('cy'))).toBeGreaterThan(0)
  })
})
