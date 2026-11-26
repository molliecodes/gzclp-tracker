/**
 * The sticky four-tab bar. Ported from the reference's `#nav` markup (line
 * 163) and `.nav` CSS (122–127), including the hand-drawn icon paths.
 *
 * Hidden entirely during a workout (reference line 461) — mid-set, the screen
 * is for logging and nothing else.
 */

import './Nav.css'

export type View = 'home' | 'workouts' | 'progress' | 'program'

const TABS: Array<{ view: View; label: string; path: string }> = [
  { view: 'home', label: 'Home', path: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z' },
  { view: 'workouts', label: 'Workouts', path: 'M3 9v6M6 7v10M18 7v10M21 9v6M6 12h12' },
  { view: 'progress', label: 'Progress', path: 'M4 19h16M6 15l4-5 4 3 5-7' },
  {
    view: 'program',
    label: 'Program',
    path: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  },
]

export function Nav({ view, onChange }: { view: View; onChange: (next: View) => void }) {
  return (
    <nav className="nav">
      <div className="in">
        {TABS.map((tab) => (
          <button
            key={tab.view}
            type="button"
            className={tab.view === view ? 'on' : ''}
            aria-current={tab.view === view ? 'page' : undefined}
            onClick={() => onChange(tab.view)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={tab.path} />
            </svg>
            {tab.label}
          </button>
        ))}
      </div>
    </nav>
  )
}
