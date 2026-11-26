/**
 * The single import site for the default GZCLP template.
 *
 * `src/state/template.ts` is the real home of `DEFAULT_TEMPLATE` (owned by
 * the state agent). This module exists so that Setup has one place to reach
 * for it: while that file was unwritten this held a structure-only
 * placeholder, and now that it has landed it is a re-export.
 *
 * `templateExerciseId` is the load-bearing part. `TemplateExercise` carries
 * no id — the template is structure with no weights at all, which is how
 * NOTES §2 is enforced structurally rather than by good intentions — so
 * `SetupLiftWeight.exerciseId` has to be derived from a lift's position, and
 * both sides must derive it the same way. `buildProgramFromTemplate` matches
 * on `(letter, templateExerciseId(letter, index))` and falls back to weight 0
 * on a miss, so a Setup screen that invented its own id scheme would throw
 * away every weight the user typed without erroring. Import the shared one.
 */

import type { WorkoutLetter } from '../../types'

export { DEFAULT_TEMPLATE, templateExerciseId } from '../../state/template'

export const LETTERS: readonly WorkoutLetter[] = ['A', 'B', 'C', 'D']
