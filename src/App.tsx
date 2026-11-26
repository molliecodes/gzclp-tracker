import { useState } from 'react'
import { Clawd } from './ui/components/Clawd'
import type { CoachBand, CoachBody, Mood } from './types'

/**
 * Phase 1 placeholder. The real shell — 4-tab nav, screens, rest timer —
 * arrives in phase 2. Until then this is a review surface for Clawd: tap him
 * for the confetti burst, and switch mood and colours to check each state.
 */

const MOODS: Array<{ mood: Mood; when: string }> = [
  { mood: 'happy', when: 'Ready when you are' },
  { mood: 'party', when: 'Just logged a workout, or a new best' },
  { mood: 'fired', when: 'Next T1 is a PR attempt' },
  { mood: 'sleepy', when: '4+ days since the last lift' },
]

const BODIES: CoachBody[] = ['clay', 'lilac', 'mint', 'sunny', 'pink']
const BANDS: CoachBand[] = ['teal', 'violet', 'coral', 'sunny', 'pink']

const SWATCH: Record<string, string> = {
  clay: '#ec7d5e',
  lilac: '#a68cf2',
  mint: '#4fc4a9',
  sunny: '#f5b43a',
  pink: '#f388ad',
  teal: '#14b39b',
  violet: '#7457f5',
  coral: '#ff6f4f',
}

export function App() {
  const [mood, setMood] = useState<Mood>('happy')
  const [body, setBody] = useState<CoachBody>('clay')
  const [band, setBand] = useState<CoachBand>('teal')

  const look = { name: 'Clawd', body, band }
  const active = MOODS.find((m) => m.mood === mood)

  return (
    <div className="app">
      <h1>GZCLP Tracker</h1>
      <p className="mut">
        Phase 1 — engine and storage are being built. Clawd preview below.
      </p>

      <section className="card">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '132px minmax(0, 1fr)',
            gap: 12,
            alignItems: 'center',
          }}
        >
          <Clawd mood={mood} look={look} />
          <div>
            <b style={{ fontSize: 17 }}>{mood}</b>
            <p className="mut" style={{ margin: '2px 0 0' }}>
              {active?.when}
            </p>
            <p className="mut" style={{ margin: '8px 0 0', fontSize: 13 }}>
              Tap him.
            </p>
          </div>
        </div>
      </section>

      <section className="card">
        <label>Mood</label>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 6,
            marginBottom: 14,
          }}
        >
          {MOODS.map((m) => (
            <button
              key={m.mood}
              className={m.mood === mood ? 'pri' : ''}
              onClick={() => setMood(m.mood)}
              style={{ borderRadius: 999, minHeight: 42, padding: 0 }}
            >
              {m.mood}
            </button>
          ))}
        </div>

        <label>Body</label>
        <div style={{ display: 'flex', gap: 8, margin: '4px 0 12px' }}>
          {BODIES.map((b) => (
            <button
              key={b}
              aria-label={`${b} body`}
              onClick={() => setBody(b)}
              style={{
                width: 40,
                height: 40,
                minHeight: 40,
                padding: 0,
                borderRadius: '50%',
                background: SWATCH[b],
                border: '3px solid var(--card)',
                boxShadow:
                  b === body ? '0 0 0 3px var(--ink)' : '0 0 0 1.5px var(--line)',
              }}
            />
          ))}
        </div>

        <label>Headband</label>
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          {BANDS.map((b) => (
            <button
              key={b}
              aria-label={`${b} headband`}
              onClick={() => setBand(b)}
              style={{
                width: 40,
                height: 40,
                minHeight: 40,
                padding: 0,
                borderRadius: '50%',
                background: SWATCH[b] ?? '#f06a9a',
                border: '3px solid var(--card)',
                boxShadow:
                  b === band ? '0 0 0 3px var(--ink)' : '0 0 0 1.5px var(--line)',
              }}
            />
          ))}
        </div>
      </section>
    </div>
  )
}
