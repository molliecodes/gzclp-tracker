/**
 * The Progress chart: heaviest set per session, one polyline per workout
 * letter the exercise appears under. Port of `drawChart` (reference 421–432).
 *
 * **The zero-size gate.** The reference early-returns when the SVG has no
 * measured width or height (line 422) and relies on a ResizeObserver to call
 * it again (463). A React mount effect alone frequently measures 0 — the first
 * layout after mount, a tab that was hidden, a parent that is still animating
 * — and would then draw nothing forever. So:
 *
 * - the container is **always rendered**, even unsized. If it weren't in the
 *   DOM there would be nothing to observe and no path back to a sized state;
 * - a `ResizeObserver` (when available) re-measures on every container resize;
 * - a `window.resize` listener covers the environments that have no
 *   `ResizeObserver` (jsdom, older Safari);
 * - only the chart *contents* are gated on `width > 0 && height > 0`.
 *
 * Series colour comes from the tier the caller passes, which the Progress
 * screen reads from the exercise's *current* program entry (reference
 * `tierOf`, 406). Editing the program can therefore recolour a historical
 * series — that is the reference's behaviour and is kept deliberately.
 *
 * Point weights arrive already converted to the display unit, so a history
 * containing both lb and kg sessions (reachable per NOTES §4) plots on one
 * scale.
 */

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { SessionLetter, Tier } from '../../types'
import { formatNumber } from '../../engine/units'
import './Chart.css'

export interface ChartPoint {
  /** Epoch ms — the x position. */
  t: number
  /** Weight in the display unit. */
  v: number
  /** Accessible dot label, e.g. "Tue, Mar 3: 150 lb". */
  title: string
}

export interface ChartSeries {
  /** Workout letter these sessions were logged under; `'-'` for imports. */
  key: SessionLetter
  /** Tier the line is coloured by — `var(--t1|t2|t3)`. */
  tier: Tier
  /** Oldest first. */
  points: ChartPoint[]
}

const PAD = { left: 40, right: 10, top: 10, bottom: 26 } as const
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Candidate y-axis steps. The reference's list starts at 5 because it is
 * lb-only; 1 and 2.5 are added so a kg history (where a 5 kg step is 11 lb)
 * still gets a readable axis.
 */
const Y_STEPS = [1, 2.5, 5, 10, 20, 25, 50, 100] as const

/** Trims binary-float dust from the axis arithmetic. */
function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

interface Axis {
  min: number
  max: number
  step: number
}

/**
 * Pads the data range by 10%, picks a step that yields at most ~5 gridlines,
 * then snaps the ends onto that step.
 *
 * The reference snaps to multiples of 5 *before* choosing the step (425–427),
 * which only works because every weight it ever sees is in pounds. Choosing
 * the step first and snapping to it generalizes to kg, at the cost of
 * occasionally drawing one gridline more than the reference would.
 */
function yAxis(lo: number, hi: number): Axis {
  const span = Math.max(10, hi - lo)
  const padded0 = Math.max(0, lo - span * 0.1)
  const padded1 = hi + span * 0.1
  const step = Y_STEPS.find((s) => (padded1 - padded0) / s <= 5) ?? 100
  const min = Math.max(0, Math.floor(padded0 / step) * step)
  const max = Math.ceil(padded1 / step) * step
  return {
    min: round6(min),
    max: round6(max > min ? max : min + step),
    step,
  }
}

function dateTick(t: number): string {
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

interface Size {
  width: number
  height: number
}

/** Measures an element on mount, on resize, and on container resize. */
function useMeasuredSize(): [RefObject<HTMLDivElement | null>, Size] {
  const ref = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })

  useEffect(() => {
    const el = ref.current
    if (el === null) return

    const measure = () => {
      const rect = el.getBoundingClientRect()
      const width = Math.round(rect.width > 0 ? rect.width : el.clientWidth)
      const height = Math.round(rect.height > 0 ? rect.height : el.clientHeight)
      // Bail out of equal measurements so a ResizeObserver firing on every
      // scroll-driven reflow can't loop through React.
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      )
    }

    measure()

    if (typeof ResizeObserver !== 'function') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  return [ref, size]
}

export function Chart({
  series,
  label,
}: {
  series: readonly ChartSeries[]
  /** `aria-label` for the whole figure, e.g. "Heaviest set per session for …". */
  label: string
}) {
  const [ref, { width, height }] = useMeasuredSize()
  const points = series.flatMap((s) => s.points)
  const sized = width > 0 && height > 0

  let body: ReactNode = null

  if (sized && points.length === 0) {
    body = (
      <text
        x={width / 2}
        y={height / 2}
        textAnchor="middle"
        fill="currentColor"
        opacity=".6"
        fontSize="14"
      >
        No data yet
      </text>
    )
  } else if (sized) {
    const times = points.map((p) => p.t)
    const values = points.map((p) => p.v)
    const x0 = Math.min(...times)
    const x1raw = Math.max(...times)
    const x1 = x1raw === x0 ? x0 + DAY_MS : x1raw
    const axis = yAxis(Math.min(...values), Math.max(...values))

    const X = (t: number) =>
      PAD.left + ((t - x0) / (x1 - x0)) * (width - PAD.left - PAD.right)
    const Y = (v: number) =>
      PAD.top +
      (1 - (v - axis.min) / (axis.max - axis.min)) * (height - PAD.top - PAD.bottom)

    const gridValues: number[] = []
    for (
      let v = Math.ceil(axis.min / axis.step) * axis.step;
      v <= axis.max + 1e-9;
      v += axis.step
    ) {
      gridValues.push(round6(v))
    }

    const tickCount = width < 520 ? 3 : 5
    const ticks = Array.from(
      { length: tickCount },
      (_, i) => x0 + ((x1 - x0) * i) / (tickCount - 1),
    )

    body = (
      <>
        {gridValues.map((v) => (
          <g key={`g${v}`}>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={Y(v)}
              y2={Y(v)}
              stroke="currentColor"
              opacity=".12"
            />
            <text
              x={PAD.left - 6}
              y={Y(v) + 4}
              textAnchor="end"
              fontSize="11"
              fill="currentColor"
              opacity=".6"
            >
              {formatNumber(v)}
            </text>
          </g>
        ))}

        {ticks.map((t, i) => (
          <text
            key={`t${i}`}
            x={X(t)}
            y={height - 6}
            textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}
            fontSize="11"
            fill="currentColor"
            opacity=".6"
          >
            {dateTick(t)}
          </text>
        ))}

        {series.map((s) => {
          const colour = `var(--t${s.tier})`
          return (
            <g key={s.key}>
              <polyline
                fill="none"
                stroke={colour}
                strokeWidth="2.2"
                strokeLinejoin="round"
                points={s.points
                  .map((p) => `${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`)
                  .join(' ')}
              />
              {s.points.map((p) => (
                <circle
                  key={`${p.t}-${p.v}`}
                  cx={X(p.t).toFixed(1)}
                  cy={Y(p.v).toFixed(1)}
                  r="3"
                  fill={colour}
                >
                  <title>{p.title}</title>
                </circle>
              ))}
            </g>
          )
        })}
      </>
    )
  }

  return (
    <div className="fig" ref={ref}>
      {/* `color` is set so the gridlines' `currentColor` is the page ink
          rather than the coral inherited from a parent card (reference 431). */}
      <svg role="img" aria-label={label} style={{ color: 'var(--ink)' }}>
        {body}
      </svg>
    </div>
  )
}
