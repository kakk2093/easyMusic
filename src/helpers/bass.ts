import type { SongKey } from '../music/scale'
import type { Note } from '../song/types'
import { between, chance, pick, rng } from './random'
import { chordAt, degreePitch, rootNear } from './theory'

export const BASS_STYLES = {
  offbeat: 'Offbeat (house)',
  eighths: 'Driving 8ths (techno)',
  rolling: 'Rolling 16ths',
  acid: 'Acid line',
  long: 'Long notes (DnB, reese)',
  kick: '808 on the kick (trap)',
} as const

export type BassStyle = keyof typeof BASS_STYLES

export interface BassOptions {
  style: BassStyle
  /** Scale degrees of the chord progression, spread over the pattern. */
  degrees: number[]
  density: number
  seed: number
  /** Kick row of the pattern (velocities), for the 808 style. */
  kick?: number[]
}

/** Lowest bass root: E1. */
const FLOOR = 28

/** A bassline for one pattern, in the song key, following the progression's roots. */
export function generateBass(key: SongKey, length: number, opts: BassOptions): Note[] {
  const r = rng(opts.seed)
  const notes: Note[] = []
  const rootAt = (step: number) => {
    const { index } = chordAt(opts.degrees, length, step)
    return rootNear(key, opts.degrees[index], FLOOR)
  }
  const add = (start: number, len: number, pitch: number, velocity: number) => {
    if (start >= length) return
    notes.push({ start, length: Math.max(1, Math.min(len, length - start)), pitch, velocity: Math.round(velocity * 100) / 100 })
  }

  switch (opts.style) {
    case 'offbeat':
      for (let s = 2; s < length; s += 4) {
        const root = rootAt(s)
        add(s, 2, chance(r, opts.density * 0.25) ? root + 12 : root, between(r, 0.75, 0.9))
      }
      break
    case 'eighths':
      for (let s = 0; s < length; s += 2) add(s, 1, rootAt(s), s % 4 === 2 ? 0.9 : 0.65)
      break
    case 'rolling':
      for (let s = 0; s < length; s++) {
        if (s % 4 === 0) continue // leave room for the kick
        const root = rootAt(s)
        add(s, 1, chance(r, opts.density * 0.3) ? root + 12 : root, s % 4 === 2 ? 0.9 : 0.7)
      }
      break
    case 'acid': {
      for (let s = 0; s < length; s++) {
        if (!chance(r, 0.35 + opts.density * 0.5)) continue
        const root = rootAt(s)
        const { index } = chordAt(opts.degrees, length, s)
        const deg = opts.degrees[index]
        const choices = [root, root, root + 12, degreePitch(key, deg + 2, root), degreePitch(key, deg + 4, root)]
        // Some notes are held into the next one: in a mono synth they glide.
        add(s, chance(r, 0.25) ? 2 : 1, pick(r, choices), chance(r, 0.3) ? 1 : 0.7)
      }
      break
    }
    case 'long':
      for (let s = 0; s < length; ) {
        const { span, spanStart } = chordAt(opts.degrees, length, s)
        const end = spanStart + span
        add(s, end - s - (chance(r, opts.density * 0.5) ? 2 : 0), rootAt(s), 0.85)
        if (end - s > 4 && chance(r, opts.density * 0.5)) add(end - 2, 2, rootAt(s) + 12, 0.7)
        s = end
      }
      break
    case 'kick': {
      const kick = opts.kick ?? []
      const hits = kick.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0 && i < length)
      const starts = hits.length ? hits : [0, length / 2]
      starts.forEach((s, i) => {
        const next = starts[i + 1] ?? length
        add(s, Math.min(8, next - s), rootAt(s), 0.9)
      })
      break
    }
  }
  return notes
}
