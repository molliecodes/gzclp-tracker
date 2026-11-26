/**
 * Home's three count tiles. Reference: `vHome`'s `.stats` block (378) and the
 * `.stats`/`.stat` CSS (60–64).
 *
 * The counts come from `homeStats()` in the engine — this component only lays
 * them out, so Home and the engine stay the single source of the arithmetic.
 */

import type { HomeStats } from '../../engine/stats'
import './StatTiles.css'

export function StatTiles({ stats }: { stats: HomeStats }) {
  const tiles: Array<{ value: number; label: string }> = [
    { value: stats.thisWeek, label: 'workouts this week' },
    { value: stats.last30Days, label: 'in the last 30 days' },
    { value: stats.allTime, label: 'logged all-time' },
  ]
  return (
    <div className="stats">
      {tiles.map((t) => (
        <div className="stat" key={t.label}>
          <b>{t.value}</b>
          <span>{t.label}</span>
        </div>
      ))}
    </div>
  )
}
