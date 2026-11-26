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
   * `from` defaults to the program's unit, which is where most weights on
   * screen come from.
   */
  weight(value: number, from?: Unit): string
  /**
   * Formats a number that is **already in display units** — chart stats and
   * anything you converted yourself. Without this, callers were passing
   * `display.unit` into `weight()` to defeat its default, which reads as a
   * mistake even when it's correct.
   */
  format(value: number): string
  /** Converts without formatting — for chart axes and arithmetic. */
  convert(value: number, from?: Unit): number
  /**
   * The inverse of `convert`: takes a number the user typed in display units
   * and returns it in the program's storage unit, ready to persist. Needed by
   * the finish summary, where an edited next weight has to land on
   * `ProgramExercise.weight`.
   */
  toStorage(value: number): number
  /**
   * Parses a user-typed string into a storage-unit number, or null if it
   * isn't a usable weight. Returns null — not 0 — for blank or junk input, so
   * a cleared field can fall back to the engine's value instead of writing a
   * zero that would wreck someone's next session.
   */
  parse(text: string): number | null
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
      format: (value) => formatWeight(value, unit),
      convert: (value, from = programUnit) => toDisplay(value, from),
      toStorage: (value) => convertWeight(value, unit, programUnit),
      parse: (text) => {
        const n = Number.parseFloat(text)
        if (!Number.isFinite(n) || n < 0) return null
        return convertWeight(n, unit, programUnit)
      },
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
