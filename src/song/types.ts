import type { DelayParams, Effect, ReverbParams, Sends, Sidechain } from '../audio/mixTypes'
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
  /** Sends to the reverb / delay returns (taken before the drum bus). */
  sends: Sends
  /** Play only this part of the sample, seconds (slicer). null = whole sample. */
  region: { start: number; end: number } | null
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
  /** Channel fader, dB, -60 .. +6 */
  volume: number
  pan: number
  mute: boolean
  solo: boolean
  /** Insert effects of the channel, in order. */
  fx: Effect[]
  sends: Sends
  sidechain: Sidechain
}

/** Mixer settings that do not belong to a single pad or track. */
export interface MixerState {
  /** Bus that all drum pads feed. */
  drums: { volume: number; pan: number; mute: boolean; fx: Effect[]; sidechain: Sidechain }
  master: { volume: number; fx: Effect[] }
  reverb: ReverbParams & { mute: boolean }
  delay: DelayParams & { mute: boolean }
  /** Pad whose hits trigger sidechain ducking (usually the kick), or null. */
  sidechainSource: string | null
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

/** A pattern placed on the song timeline. Positions in steps (16 per bar). */
export interface Clip {
  id: string
  pattern: string
  /** Timeline row, 0-based (rows are only for layout; every clip plays everything in its pattern). */
  lane: number
  start: number
  /** Longer than the pattern = the pattern repeats; shorter = it is cut. */
  length: number
}

export interface Arrangement {
  clips: Clip[]
  /** Loop region in steps; null = the whole song. */
  loop: { start: number; end: number } | null
}

export const SONG_FORMAT = 'easymusic-song'
export const SONG_VERSION = 5

export interface Song {
  format: typeof SONG_FORMAT
  version: typeof SONG_VERSION
  bpm: number
  /** MPC-style swing, 50 (straight) .. 75. */
  swing: number
  /** Key of the song; the piano roll highlights and snaps to it. */
  key: SongKey
  pads: Pad[]
  tracks: SynthTrack[]
  mixer: MixerState
  patterns: Pattern[]
  arrangement: Arrangement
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
  maxPatterns: 32,
  lanes: 8,
  maxClips: 256,
  /** Longest song, in steps (64 bars at 16 steps). */
  maxSongSteps: 1024,
  stepsPerBar: 16,
  /** MIDI note range of the piano roll. */
  midi: { min: 0, max: 127 },
} as const

export const DEFAULT_VELOCITY = 0.8
