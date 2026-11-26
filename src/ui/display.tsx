/**
 * The single place storage units become display units.
 *
 * Weights are stored in the unit they were entered in and never rewritten
 * (NOTES §4, B2), so almost every number on screen needs converting before it
 * is shown — and the source unit differs by record: a session carries its own,
 * the program carries another, and the user's display preference is a third.
 * Threading three units through every screen is how that drifts.
 *
 * So screens call `useDisplay()` and never pass a unit into an engine call.
 * Engine-authored message strings (the finish summary) are the one exception:
 * they are already formatted and are rendered verbatim.
 */

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { Unit } from '../types'
import { convertWeight, unitMeta } from '../engine/units'
import { platesForWeight } from '../engine/plates'
import { formatWeight, plateHint } from '../engine/format'

export interface Display {
  /** The unit the user reads in. */
  unit: Unit
  /** Short label, "lb" or "kg". */
  label: string
  /** Smallest sensible step for an input's increment field. */
  minPlate: number
  /**
   * Formats a weight for display, converting from the unit it is stored in.
   * `from` defaults to the display unit, i.e. "this number is already mine".
   */
  weight(value: number, from?: Unit): string
  /** Converts without formatting — for chart axes and arithmetic. */
  convert(value: number, from?: Unit): number
  /**
   * Per-side plate hint for a barbell lift, or '' for anything else. Takes the
   * weight in its stored unit and renders in the display unit, so the plates
   * listed are the ones actually on the user's bar.
   */
  plates(exerciseName: string, value: number, from?: Unit): string
}

const DisplayContext = createContext<Display | null>(null)

export function DisplayProvider({
  unit,
  /** The unit the program's weights are stored in; usually the same. */
  programUnit,
  children,
}: {
  unit: Unit
  programUnit: Unit
  children: ReactNode
}) {
  const value = useMemo<Display>(() => {
    const meta = unitMeta(unit)
    const toDisplay = (value: number, from: Unit = unit) => convertWeight(value, from, unit)
    return {
      unit,
      label: meta.label,
      minPlate: meta.minPlate,
      weight: (value, from = programUnit) => formatWeight(toDisplay(value, from), unit),
      convert: (value, from = programUnit) => toDisplay(value, from),
      plates: (exerciseName, value, from = programUnit) =>
        plateHint(platesForWeight(exerciseName, toDisplay(value, from), unit)),
    }
  }, [unit, programUnit])

  return <DisplayContext.Provider value={value}>{children}</DisplayContext.Provider>
}

export function useDisplay(): Display {
  const value = useContext(DisplayContext)
  if (value === null) {
    throw new Error('useDisplay must be called inside a <DisplayProvider>')
  }
  return value
}
