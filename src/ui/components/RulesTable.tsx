/**
 * The "How progression works" card. A verbatim port of the reference's rules
 * table (lines 451–455), which is already unit-neutral — it names schemes and
 * "increments", never pounds — so it needs no unit threading.
 *
 * Scheme strings come from `stageLabel` rather than being typed out, so the
 * ladders can only ever be described one way (NOTES §8).
 */

import { stageLabel } from '../../engine/schemes'

const T1 = [stageLabel(1, 0), stageLabel(1, 1), stageLabel(1, 2)]
const T2 = [stageLabel(2, 0), stageLabel(2, 1), stageLabel(2, 2)]
const T3 = stageLabel(3, 0)

export function RulesTable() {
  return (
    <section className="card rules">
      <table>
        <thead>
          <tr>
            <th />
            <th>All sets hit</th>
            <th>Missed</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <span className="tag t1">T1</span>
            </td>
            <td>Add weight, same stage</td>
            <td>
              {T1.join(' → ')} at the same weight. After {T1[2]}: reset to 85%, back to {T1[0]}
            </td>
          </tr>
          <tr>
            <td>
              <span className="tag t2">T2</span>
            </td>
            <td>Add weight, same stage</td>
            <td>
              {T2.join(' → ')} at the same weight. After {T2[2]}: last {T2[0]} weight + 2
              increments, back to {T2[0]}
            </td>
          </tr>
          <tr>
            <td>
              <span className="tag t3">T3</span>
            </td>
            <td colSpan={2}>
              {T3}. Add weight when the last (AMRAP) set reaches 25 reps
            </td>
          </tr>
        </tbody>
      </table>
      <p className="mut">
        A set counts as hit when you log at least the target reps at the prescribed weight or
        more. You can change any next-session weight on the finish screen or here.
      </p>
    </section>
  )
}
