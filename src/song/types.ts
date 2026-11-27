/**
 * In-memory song model. It mirrors song.json one-to-one (see docs/song-format.md),
 * so saving is just JSON.stringify of a normalized copy.
 */

/** Where a pad's sound comes from. `null` = empty pad. */
export type SampleRef =
  | { builtin: string }
  /** Path relative to the project folder, e.g. "samples/kick.wav". */
  | { file: string }
  | { url: string }
  | null

export interface Pad {
  id: string
  name: string
  sample: SampleRef
  /** Volume in dB, -60 .. +6. */
  volume: number
  /** Pitch in semitones, -24 .. +24 (changes speed, like a sampler). */
  pitch: number
  /** Decay time in seconds, 0.01 .. 4 (the sample is cut off with a fade). */
  decay: number
  /** Stereo pan, -1 (left) .. 1 (right). */
  pan: number
  mute: boolean
  solo: boolean
}

export interface Pattern {
  id: string
  name: string
  /** Number of steps (16 = one bar of sixteenth notes). */
  length: number
  /** Pad id -> velocity per step, 0 = no hit, otherwise 0.01 .. 1. */
  steps: Record<string, number[]>
}

export const SONG_FORMAT = 'easymusic-song'
export const SONG_VERSION = 1

export interface Song {
  format: typeof SONG_FORMAT
  version: typeof SONG_VERSION
  bpm: number
  pads: Pad[]
  patterns: Pattern[]
}

export const LIMITS = {
  bpm: { min: 40, max: 300 },
  volume: { min: -60, max: 6 },
  pitch: { min: -24, max: 24 },
  decay: { min: 0.01, max: 4 },
  pan: { min: -1, max: 1 },
  maxPads: 16,
} as const

export const DEFAULT_VELOCITY = 0.8
