/** Pitch classes, scales and note names. MIDI pitch 60 = C4. */

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const
export type NoteName = (typeof NOTE_NAMES)[number]

/** Scale intervals in semitones from the root. */
export const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  minorPentatonic: [0, 3, 5, 7, 10],
  majorPentatonic: [0, 2, 4, 7, 9],
  blues: [0, 3, 5, 6, 7, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
} as const satisfies Record<string, readonly number[]>

export type ScaleName = keyof typeof SCALES

export const SCALE_LABELS: Record<ScaleName, string> = {
  minor: 'Minor',
  major: 'Major',
  harmonicMinor: 'Harmonic minor',
  dorian: 'Dorian',
  phrygian: 'Phrygian',
  mixolydian: 'Mixolydian',
  minorPentatonic: 'Minor pentatonic',
  majorPentatonic: 'Major pentatonic',
  blues: 'Blues',
  chromatic: 'Chromatic',
}

export interface SongKey {
  root: NoteName
  scale: ScaleName
}

export const isNoteName = (v: unknown): v is NoteName => (NOTE_NAMES as readonly unknown[]).includes(v)
export const isScaleName = (v: unknown): v is ScaleName => typeof v === 'string' && v in SCALES

export const pitchClass = (pitch: number) => ((pitch % 12) + 12) % 12

export const rootIndex = (key: SongKey) => NOTE_NAMES.indexOf(key.root)

export function inScale(pitch: number, key: SongKey): boolean {
  return (SCALES[key.scale] as readonly number[]).includes(pitchClass(pitch - rootIndex(key)))
}

export const isRoot = (pitch: number, key: SongKey) => pitchClass(pitch - rootIndex(key)) === 0

/** Nearest pitch that belongs to the scale; ties go down. */
export function snapToScale(pitch: number, key: SongKey): number {
  for (let d = 0; d < 12; d++) {
    if (inScale(pitch - d, key)) return pitch - d
    if (inScale(pitch + d, key)) return pitch + d
  }
  return pitch
}

/** "C4" for 60, "A#1" for 34. */
export function noteName(pitch: number): string {
  return `${NOTE_NAMES[pitchClass(pitch)]}${Math.floor(pitch / 12) - 1}`
}

export const isBlackKey = (pitch: number) => [1, 3, 6, 8, 10].includes(pitchClass(pitch))

export const midiToFreq = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12)
