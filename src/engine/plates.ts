/**
 * Per-side plate breakdown for barbell lifts, unit-aware.
 *
 * Reference: `PLATES`/`plates` (185–186):
 * ```
 * const PLATES=[45,35,25,10,5,2.5];
 * function plates(name,w){
 *   if(!/barbell/i.test(name))return"";
 *   if(w<45)return"";
 *   if(w===45)return"empty bar";
 *   let side=(w-45)/2,out=[];
 *   for(const p of PLATES){while(side>=p-1e-9){out.push(p);side-=p}}
 *   return out.join(" + ")+" / side"+(side>0.01?" (+"+fmt(side*2)+")":"")
 * }
 * ```
 * Ported as structured data — the plates array plus any leftover that
 * couldn't be made from the plate set — rather than a pre-formatted string.
 * String rendering lives in format.ts (`plateHint`).
 */

import type { Unit } from '../types'
import { unitMeta } from './units'

export type PlateBreakdown =
  | { status: 'not-barbell' }
  | { status: 'below-bar'; bar: number }
  | { status: 'empty-bar'; bar: number }
  | { status: 'plates'; bar: number; plates: readonly number[]; leftoverPerSide: number }

/** Matches the reference's barbell detection: name contains "barbell", case-insensitive. */
const BARBELL_NAME = /barbell/i

/** Tolerance for "does this plate fit on the remaining side weight" (reference: `p-1e-9`). */
const FIT_EPSILON = 1e-9

export function platesForWeight(name: string, weight: number, unit: Unit): PlateBreakdown {
  if (!BARBELL_NAME.test(name)) return { status: 'not-barbell' }

  const meta = unitMeta(unit)
  const bar = meta.barWeight

  if (weight < bar) return { status: 'below-bar', bar }
  if (weight === bar) return { status: 'empty-bar', bar }

  let side = (weight - bar) / 2
  const out: number[] = []
  for (const plate of meta.plates) {
    while (side >= plate - FIT_EPSILON) {
      out.push(plate)
      side -= plate
    }
  }
  // Any remainder that can't be made from the plate set is reported, not
  // dropped — e.g. a weight that isn't reachable with this unit's plates.
  const leftoverPerSide = side > FIT_EPSILON ? side : 0
  return { status: 'plates', bar, plates: out, leftoverPerSide }
}
