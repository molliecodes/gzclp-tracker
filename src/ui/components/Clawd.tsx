import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { CoachBand, CoachBody, CoachLook, Mood } from '../../types'
import './Clawd.css'

/**
 * Clawd, the coach on the Home screen.
 *
 * Original artwork, drawn to the proportions of Anthropic's Clawd: a blocky
 * terracotta body roughly 10 units wide by 6 tall, four stubby legs, two arm
 * nubs, two tall slit eyes, and no mouth at rest. Flat 2D — depth comes from
 * overlap and a darker shade on the back legs, never from perspective.
 *
 * Hand-authored inline SVG rather than the p5.brush animation kit it's based
 * on: that kit renders video headlessly, which can't react to a tap, would add
 * about a megabyte to the bundle, and would drain battery in a PWA that has to
 * survive a whole gym session.
 *
 * The mood/tap contract matches the character it replaces, so the Home screen
 * passes a MoodState and gets a reaction without knowing how Clawd is drawn.
 */

const BODY: Record<CoachBody, { base: string; shade: string; light: string }> = {
  clay: { base: '#ec7d5e', shade: '#cf6246', light: '#f8b39d' },
  lilac: { base: '#a68cf2', shade: '#8467d8', light: '#d6c9fb' },
  mint: { base: '#4fc4a9', shade: '#33a68c', light: '#a6e5d5' },
  sunny: { base: '#f5b43a', shade: '#d6942a', light: '#fbd98c' },
  pink: { base: '#f388ad', shade: '#d6658e', light: '#fbc4d8' },
}

const BAND: Record<CoachBand, string> = {
  teal: '#14b39b',
  violet: '#7457f5',
  coral: '#ff6f4f',
  sunny: '#ffc23d',
  pink: '#f06a9a',
}

const INK = '#2d1f2b'
const BLUSH = '#ff8fa8'
const CONFETTI_COLORS = ['#ff6f4f', '#7457f5', '#14b39b', '#ffc23d', '#f388ad']

/** Wraps around the palette. Keeps the return type a plain string. */
function confettiColor(i: number): string {
  return CONFETTI_COLORS[i % CONFETTI_COLORS.length] ?? '#ff6f4f'
}

/** Body box: x 20–130, y 36–104. Eyes are slits in its upper half. */
const EYE = { left: 50, right: 89, top: 60, w: 11, h: 22, r: 5.5 }

function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** Tall slit eyes — Clawd's default, and the shape the other moods vary from. */
function SlitEyes({ height = EYE.h }: { height?: number }) {
  return (
    <>
      <rect
        x={EYE.left}
        y={EYE.top}
        width={EYE.w}
        height={height}
        rx={EYE.r}
        fill={INK}
      />
      <rect
        x={EYE.right}
        y={EYE.top}
        width={EYE.w}
        height={height}
        rx={EYE.r}
        fill={INK}
      />
      {/* Catchlights, offset the same way in both eyes so the gaze reads. */}
      <circle cx={EYE.left + 7.5} cy={EYE.top + 6} r="1.9" fill="#fff" opacity=".9" />
      <circle cx={EYE.right + 7.5} cy={EYE.top + 6} r="1.9" fill="#fff" opacity=".9" />
    </>
  )
}

function Blush() {
  return (
    <>
      <ellipse cx="36" cy="82" rx="7" ry="4" fill={BLUSH} opacity=".65" />
      <ellipse cx="114" cy="82" rx="7" ry="4" fill={BLUSH} opacity=".65" />
    </>
  )
}

function Face({ mood }: { mood: Mood }) {
  switch (mood) {
    /* Ready and content. Faithful to the model sheet: no mouth at rest — the
       slits plus blush carry it. */
    case 'happy':
      return (
        <>
          <SlitEyes />
          <Blush />
        </>
      )

    /* Just logged a workout, or hit a new best. Eyes squeeze shut into arcs. */
    case 'party':
      return (
        <>
          <path
            d="M48 76 Q55.5 62 63 76"
            stroke={INK}
            strokeWidth="4"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M87 76 Q94.5 62 102 76"
            stroke={INK}
            strokeWidth="4"
            strokeLinecap="round"
            fill="none"
          />
          <Blush />
          <path d="M67 86 Q75 97 83 86 Z" fill={INK} />
          <path
            d="M71 91 Q75 94 79 91"
            stroke={BLUSH}
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
          {/* Static flecks, so the party mood reads even before you tap. */}
          {(
            [
              [14, 44, 0, 18],
              [132, 52, 1, -24],
              [22, 96, 2, 40],
              [136, 92, 3, 12],
              [40, 20, 4, -16],
              [104, 18, 0, 28],
            ] as const
          ).map(([x, y, colorIndex, rotate]) => (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="7"
              height="10"
              rx="2"
              fill={confettiColor(colorIndex)}
              transform={`rotate(${rotate} ${x} ${y})`}
            />
          ))}
        </>
      )

    /* Four or more days off. Eyes drop closed, with a drifting "z z". */
    case 'sleepy':
      return (
        <>
          <path
            d="M48 70 Q55.5 78 63 70"
            stroke={INK}
            strokeWidth="3.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M87 70 Q94.5 78 102 70"
            stroke={INK}
            strokeWidth="3.5"
            strokeLinecap="round"
            fill="none"
          />
          <ellipse cx="75" cy="90" rx="4" ry="5" fill={INK} />
          <text className="clawd-zz" x="124" y="36" fill="var(--t2)">
            z
          </text>
          <text className="clawd-zz" x="134" y="20" fill="var(--t2)" fontSize="20">
            z
          </text>
        </>
      )

    /* Next T1 is a PR attempt. Narrowed eyes, hard brows, a flat set mouth. */
    case 'fired':
      return (
        <>
          <SlitEyes height={17} />
          <path
            d="M44 54 L64 60 M106 54 L86 60"
            stroke={INK}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M66 90 H84"
            stroke={INK}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M138 60 l8 -9 M142 72 l10 -3 M136 48 l7 -8 M12 60 l-8 -9 M8 72 l-10 -3"
            stroke="var(--t1)"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </>
      )
  }
}

interface ConfettiPiece {
  id: number
  left: number
  top: number
  color: string
  dx: number
  dy: number
  rotate: number
  delay: number
}

let confettiSeq = 0

function makeBurst(): ConfettiPiece[] {
  return Array.from({ length: 22 }, (_, i) => {
    const angle = Math.random() * Math.PI * 2
    const distance = 70 + Math.random() * 90
    return {
      id: confettiSeq++,
      left: 56 + Math.random() * 20,
      top: 40 + Math.random() * 20,
      color: confettiColor(i),
      dx: Math.round(Math.cos(angle) * distance),
      dy: Math.round(Math.sin(angle) * distance * 0.7 + 40),
      rotate: Math.round(Math.random() * 720 - 360),
      delay: Math.random() * 0.12,
    }
  })
}

export interface ClawdProps {
  mood: Mood
  look: CoachLook
  /** Called after a tap starts the celebration. */
  onTap?: () => void
  /** False renders Clawd as static art — used for the Settings preview. */
  interactive?: boolean
}

export function Clawd({ mood, look, onTap, interactive = true }: ClawdProps) {
  const clipId = useId()
  const [isJumping, setJumping] = useState(false)
  const [confetti, setConfetti] = useState<ConfettiPiece[]>([])
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  useEffect(
    () => () => {
      for (const t of timers.current) clearTimeout(t)
    },
    [],
  )

  /** Exposed so the Home screen can celebrate a save without a synthetic tap. */
  const celebrate = useCallback(() => {
    if (prefersReducedMotion()) return
    setJumping(true)
    setConfetti(makeBurst())
    timers.current.push(
      setTimeout(() => setJumping(false), 700),
      setTimeout(() => setConfetti([]), 1700),
    )
  }, [])

  const handleTap = useCallback(() => {
    celebrate()
    onTap?.()
  }, [celebrate, onTap])

  const body = BODY[look.body] ?? BODY.clay
  const band = BAND[look.band] ?? BAND.teal

  const art = (
    <svg
      className={`clawd${isJumping ? ' is-jumping' : ''}`}
      viewBox="0 0 150 140"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="20" y="36" width="110" height="68" rx="18" />
        </clipPath>
      </defs>

      {/* Contact shadow, tinted from the page's ink colour. */}
      <ellipse cx="75" cy="131" rx="44" ry="5" fill="currentColor" opacity=".08" />

      <g className="clawd-bob">
        {/* Back legs and arm nubs sit behind the body in the darker shade —
            that overlap is the only depth cue. */}
        <rect x="36" y="94" width="15" height="32" rx="7.5" fill={body.shade} />
        <rect x="99" y="94" width="15" height="32" rx="7.5" fill={body.shade} />
        <rect x="9" y="62" width="17" height="13" rx="6.5" fill={body.shade} />
        <rect x="124" y="62" width="17" height="13" rx="6.5" fill={body.shade} />

        {/* Front legs */}
        <rect x="23" y="97" width="16" height="29" rx="8" fill={body.base} />
        <rect x="111" y="97" width="16" height="29" rx="8" fill={body.base} />

        {/* The block itself */}
        <rect x="20" y="36" width="110" height="68" rx="18" fill={body.base} />

        {/* Top-edge highlight, clipped so it follows the rounded corners. */}
        <g clipPath={`url(#${clipId})`}>
          <rect x="20" y="36" width="110" height="9" fill={body.light} opacity=".45" />
          {/* Sweatband. Clawd has no separate head, so the headband colour
              lands as a band across the top of the body. */}
          <rect x="20" y="45" width="110" height="13" fill={band} />
          <path
            d="M20 51.5 H130"
            stroke="#fff"
            strokeWidth="2"
            opacity=".75"
            fill="none"
          />
        </g>
        {/* Band tail, flicking out past the body edge. */}
        <path d="M129 47 l15 -6 l-3 15 z" fill={band} />

        <Face mood={mood} />
      </g>
    </svg>
  )

  if (!interactive) return art

  return (
    <button
      type="button"
      className="clawd-tap"
      onClick={handleTap}
      aria-label={`Celebrate with ${look.name}`}
    >
      {art}
      {confetti.map((piece) => (
        <i
          key={piece.id}
          className="clawd-confetti"
          style={{
            left: `${piece.left}px`,
            top: `${piece.top}px`,
            background: piece.color,
            animationDelay: `${piece.delay.toFixed(2)}s`,
            ['--dx' as string]: `${piece.dx}px`,
            ['--dy' as string]: `${piece.dy}px`,
            ['--r' as string]: `${piece.rotate}deg`,
          }}
        />
      ))}
    </button>
  )
}
