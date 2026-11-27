import type { SynthParams } from '../audio/synthParams'
import type { SongKey } from '../music/scale'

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

/** A note of a synth track. Positions and lengths are in steps (sixteenth notes). */
export interface Note {
  start: number
  length: number
  /** MIDI pitch, 60 = C4. */
  pitch: number
  /** 0.01 .. 1 */
  velocity: number
}

/** An instrument track played from the piano roll. */
export interface SynthTrack {
  id: string
  name: string
  synth: SynthParams
  /** dB, -60 .. +6 */
  volume: number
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
  /** Synth track id -> notes. */
  notes: Record<string, Note[]>
}

export const SONG_FORMAT = 'easymusic-song'
export const SONG_VERSION = 2

export interface Song {
  format: typeof SONG_FORMAT
  version: typeof SONG_VERSION
  bpm: number
  /** Key of the song; the piano roll highlights and snaps to it. */
  key: SongKey
  pads: Pad[]
  tracks: SynthTrack[]
  patterns: Pattern[]
}

export const LIMITS = {
  bpm: { min: 40, max: 300 },
  volume: { min: -60, max: 6 },
  pitch: { min: -24, max: 24 },
  decay: { min: 0.01, max: 4 },
  pan: { min: -1, max: 1 },
  maxPads: 16,
  maxTracks: 8,
  /** Allowed pattern lengths in the UI (1, 2, 4 bars). */
  patternLengths: [16, 32, 64],
  maxPatternLength: 64,
  /** MIDI note range of the piano roll. */
  midi: { min: 0, max: 127 },
} as const

export const DEFAULT_VELOCITY = 0.8
