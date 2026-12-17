import { useEffect, useRef, useState } from 'react'
import './StartupSplash.css'

/** Same rendered pedal cycle the customer and rider apps use on cold start. */
const CYCLE = { frames: 48, columns: 8, rows: 6, durationMs: 1500 }
const TIMING = { minimum: 1700, reducedMinimum: 140, deadline: 4000, fade: 240 }

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Draws one pose of the sprite sheet at a time; React does not re-render per frame. */
function RidingScene({ reduced }: { reduced: boolean }) {
  const sprite = useRef<HTMLDivElement>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const image = new Image()
    image.onload = () => setLoaded(true)
    image.src = '/startup/rider-cycle.webp'
  }, [])

  useEffect(() => {
    if (!loaded || reduced) return
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const frame = Math.floor((((now - start) % CYCLE.durationMs) / CYCLE.durationMs) * CYCLE.frames)
      const col = frame % CYCLE.columns
      const row = Math.floor(frame / CYCLE.columns)
      if (sprite.current) {
        sprite.current.style.backgroundPosition = `${(col / (CYCLE.columns - 1)) * 100}% ${(row / (CYCLE.rows - 1)) * 100}%`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [loaded, reduced])

  const running = loaded && !reduced
  return (
    <div className="fl-splash-scene" aria-hidden="true">
      <div className="fl-splash-halo" />
      <div
        ref={sprite}
        className="fl-splash-sprite"
        style={{ backgroundImage: `url(${running ? '/startup/rider-cycle.webp' : '/startup/rider-poster.webp'})`,
          backgroundSize: running ? `${CYCLE.columns * 100}% ${CYCLE.rows * 100}%` : 'contain' }}
      />
    </div>
  )
}

/** Mounted once above the app. The app renders underneath; this only covers work already happening. */
export function StartupSplash() {
  const reduced = prefersReducedMotion()
  const [held, setHeld] = useState(false)
  const [ready, setReady] = useState(false)
  const [timedOut, setTimedOut] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [gone, setGone] = useState(false)

  useEffect(() => {
    const hold = setTimeout(() => setHeld(true), reduced ? TIMING.reducedMinimum : TIMING.minimum)
    const deadline = setTimeout(() => setTimedOut(true), TIMING.deadline)
    const fonts = document.fonts?.ready ?? Promise.resolve()
    fonts.then(() => setReady(true))
    return () => { clearTimeout(hold); clearTimeout(deadline) }
  }, [reduced])

  const leave = held && (ready || timedOut)
  useEffect(() => {
    if (!leave) return
    setLeaving(true)
    const done = setTimeout(() => setGone(true), reduced ? 150 : TIMING.fade + 60)
    return () => clearTimeout(done)
  }, [leave, reduced])

  if (gone) return null
  return (
    <div className={`fl-splash${leaving ? ' fl-splash--leaving' : ''}`} role="progressbar" aria-busy="true" aria-label="Fleet24 Admin is loading">
      <div className="fl-splash-content">
        <div className="fl-splash-eyebrow"><span className="fl-splash-dot" />EVERY ORDER, UNDER CONTROL</div>
        <RidingScene reduced={reduced} />
        <div className="fl-splash-brand">
          <h1 className="fl-splash-wordmark">Fleet<span>24</span></h1>
          <p className="fl-splash-role">ADMIN CONSOLE</p>
          <p className="fl-splash-tagline">Keep every delivery moving.</p>
        </div>
      </div>
    </div>
  )
}
