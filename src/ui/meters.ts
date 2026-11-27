import { engine } from '../state/app'

/**
 * Level meters without React re-renders: elements register here and one
 * requestAnimationFrame loop writes their heights straight to the DOM.
 */
const elements = new Map<string, Set<HTMLElement>>()
const shown = new Map<string, number>()
let raf = 0

const MIN_DB = -60
const MAX_DB = 6

/** Meter height for a level, 0..1. */
export const meterPosition = (db: number) => Math.min(1, Math.max(0, (db - MIN_DB) / (MAX_DB - MIN_DB)))

function frame(): void {
  const levels = engine.mixer.meters()
  for (const [id, els] of elements) {
    const db = levels[id] ?? -Infinity
    // Instant rise, smooth fall (about 20 dB per second at 60 fps).
    const prev = shown.get(id) ?? MIN_DB
    const value = Math.max(Number.isFinite(db) ? db : MIN_DB, prev - 0.35)
    shown.set(id, value)
    for (const el of els) {
      el.style.height = `${meterPosition(value) * 100}%`
      el.classList.toggle('clip', value > -0.1)
    }
  }
  raf = elements.size ? requestAnimationFrame(frame) : 0
}

/** Attach a meter bar element to a mixer channel ('master', 'drums', 'reverb', 'delay' or a track id). */
export function registerMeter(id: string, el: HTMLElement): () => void {
  let set = elements.get(id)
  if (!set) elements.set(id, (set = new Set()))
  set.add(el)
  if (!raf) raf = requestAnimationFrame(frame)
  return () => {
    set.delete(el)
    if (set.size === 0) elements.delete(id)
  }
}
