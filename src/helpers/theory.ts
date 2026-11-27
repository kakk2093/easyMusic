import { NOTE_NAMES, SCALES, type ScaleName, type SongKey } from '../music/scale'

/** Seven-note scale used for chords: pentatonic / blues / chromatic borrow their parent. */
const PARENT: Partial<Record<ScaleName, ScaleName>> = {
  minorPentatonic: 'minor',
  blues: 'minor',
  majorPentatonic: 'major',
  chromatic: 'minor',
}

export function diatonic(key: SongKey): readonly number[] {
  return SCALES[PARENT[key.scale] ?? key.scale]
}

/** True for scales whose first chord is minor (minor, dorian, phrygian…). */
export const isMinorKey = (key: SongKey) => diatonic(key)[2] === 3

/**
 * Pitch of scale degree `degree` (0 = root; may be negative or ≥ 7 for other
 * octaves), counting from the root in the octave that starts at or above `floor`.
 */
export function degreePitch(key: SongKey, degree: number, floor: number): number {
  const sc = diatonic(key)
  const root = NOTE_NAMES.indexOf(key.root)
  const base = floor + ((root - floor) % 12 + 12) % 12
  const oct = Math.floor(degree / 7)
  return base + sc[((degree % 7) + 7) % 7] + 12 * oct
}

/** Lowest pitch ≥ floor with the pitch class of scale degree `degree`. */
export function rootNear(key: SongKey, degree: number, floor: number): number {
  const p = degreePitch(key, degree, floor)
  return p - 12 * Math.floor((p - floor) / 12)
}

export interface Progression {
  id: string
  label: string
  /** Scale degrees, one chord each (0 = i / I). */
  degrees: number[]
  /** Which kind of key it is written for (all work in any key). */
  mood: 'minor' | 'major'
}

export const PROGRESSIONS: Progression[] = [
  { id: 'm1', label: 'i – VI – III – VII', degrees: [0, 5, 2, 6], mood: 'minor' },
  { id: 'm2', label: 'i – iv – v – i', degrees: [0, 3, 4, 0], mood: 'minor' },
  { id: 'm3', label: 'i – VII – VI – VII', degrees: [0, 6, 5, 6], mood: 'minor' },
  { id: 'm4', label: 'i – VI – iv – v', degrees: [0, 5, 3, 4], mood: 'minor' },
  { id: 'm5', label: 'i – iv', degrees: [0, 3], mood: 'minor' },
  { id: 'm6', label: 'i (one chord)', degrees: [0], mood: 'minor' },
  { id: 'M1', label: 'I – V – vi – IV', degrees: [0, 4, 5, 3], mood: 'major' },
  { id: 'M2', label: 'vi – IV – I – V', degrees: [5, 3, 0, 4], mood: 'major' },
  { id: 'M3', label: 'ii – V – I – I', degrees: [1, 4, 0, 0], mood: 'major' },
  { id: 'M4', label: 'I – IV', degrees: [0, 3], mood: 'major' },
]

export const progressionById = (id: string) => PROGRESSIONS.find((p) => p.id === id) ?? PROGRESSIONS[0]

/** Default progression that suits the key. */
export const defaultProgression = (key: SongKey) => (isMinorKey(key) ? 'm1' : 'M1')

/**
 * Chord on a scale degree (stacked thirds inside the scale), voiced near
 * `target` (average pitch) and, if given, close to the previous chord.
 */
export function chordVoicing(key: SongKey, degree: number, size: 3 | 4, target: number, prev: number[] | null): number[] {
  const tones = Array.from({ length: size }, (_, i) => degree + i * 2)
  const candidates: number[][] = []
  for (let base = target - 24; base <= target + 12; base += 12) {
    const root = tones.map((d) => degreePitch(key, d, base))
    // Root position and inversions.
    for (let inv = 0; inv < size; inv++) {
      const v = root.map((p, i) => (i < inv ? p + 12 : p)).sort((a, b) => a - b)
      candidates.push(v)
    }
  }
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
  const goal = prev ? avg(prev) * 0.6 + target * 0.4 : target
  let best = candidates[0]
  for (const c of candidates) if (Math.abs(avg(c) - goal) < Math.abs(avg(best) - goal)) best = c
  return best
}

/** Which chord of the progression plays at `step`, the chord spread evenly over `length`. */
export function chordAt(degrees: number[], length: number, step: number): { index: number; spanStart: number; span: number } {
  const span = Math.max(4, Math.floor(length / degrees.length))
  const index = Math.floor(step / span) % degrees.length
  return { index, spanStart: Math.floor(step / span) * span, span }
}
