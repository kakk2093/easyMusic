import { BUILTIN_DRUMS, BUILTIN_LABELS } from '../audio/drumSynth'
import { DEFAULT_DELAY, DEFAULT_REVERB, NO_SENDS, NO_SIDECHAIN } from '../audio/mixTypes'
import { presetCopy } from '../audio/synthParams'
import {
  SONG_FORMAT,
  SONG_VERSION,
  type MixerState,
  type Note,
  type Pad,
  type SampleRef,
  type Song,
  type SynthTrack,
} from './types'

export function makePad(id: string, name: string, sample: SampleRef): Pad {
  return {
    id,
    name,
    sample,
    volume: -3,
    pitch: 0,
    decay: 4,
    pan: 0,
    mute: false,
    solo: false,
    sends: { ...NO_SENDS },
    region: null,
  }
}

export function makeTrack(id: string, name: string, presetName: string): SynthTrack {
  return {
    id,
    name,
    synth: presetCopy(presetName),
    volume: -6,
    pan: 0,
    mute: false,
    solo: false,
    fx: [],
    sends: { ...NO_SENDS },
    sidechain: { ...NO_SIDECHAIN },
  }
}

/** Mixer of a new or old (pre-v3) song: everything neutral, kick as sidechain trigger if present. */
export function defaultMixer(sidechainSource: string | null): MixerState {
  return {
    drums: { volume: 0, pan: 0, mute: false, fx: [], sidechain: { ...NO_SIDECHAIN } },
    master: { volume: -3, fx: [] },
    reverb: { ...DEFAULT_REVERB, mute: false },
    delay: { ...DEFAULT_DELAY, mute: false },
    sidechainSource,
  }
}

export function emptySteps(length: number): number[] {
  return new Array<number>(length).fill(0)
}

/** Parse a "x...x..." string into velocities: X = 1, x = 0.8, o = 0.5, anything else = 0. */
function parseRow(s: string): number[] {
  return [...s].map((c) => (c === 'X' ? 1 : c === 'x' ? 0.8 : c === 'o' ? 0.5 : 0))
}

/**
 * New song: the eight built-in drums with a simple house groove and an
 * offbeat bass in A minor, so Play sounds right away.
 */
export function createDefaultSong(): Song {
  const pads = BUILTIN_DRUMS.map((name) => makePad(name, BUILTIN_LABELS[name], { builtin: name }))
  const groove: Record<string, string> = {
    kick: 'X...X...X...X...',
    clap: '....x.......x...',
    hat: 'o.o.o.o.o.o.o.oo',
    openhat: '..x...x...x...x.',
  }
  const steps: Record<string, number[]> = {}
  for (const pad of pads) steps[pad.id] = groove[pad.id] ? parseRow(groove[pad.id]) : emptySteps(16)

  // A little room on the clap and open hat.
  for (const pad of pads) {
    if (pad.id === 'clap') pad.sends = { reverb: 0.5, delay: 0.25 }
    if (pad.id === 'openhat') pad.sends.delay = 0.3
  }

  const bass = makeTrack('bass', 'Bass', 'House Bass')
  // The classic house pump: the kick ducks the bass.
  bass.sidechain = { amount: 0.6, release: 0.18 }
  // A1, A1, A1, C2 on the offbeats.
  const bassNotes: Note[] = [2, 6, 10, 14].map((start, i) => ({
    start,
    length: 2,
    pitch: i === 3 ? 36 : 33,
    velocity: 0.8,
  }))

  return {
    format: SONG_FORMAT,
    version: SONG_VERSION,
    bpm: 124,
    swing: 50,
    key: { root: 'A', scale: 'minor' },
    pads,
    tracks: [bass],
    mixer: defaultMixer('kick'),
    patterns: [{ id: 'main', name: 'Pattern 1', length: 16, steps, notes: { [bass.id]: bassNotes } }],
    // Four bars of the groove on the timeline.
    arrangement: { clips: [{ id: 'clip1', pattern: 'main', lane: 0, start: 0, length: 64 }], loop: null },
  }
}

function uniqueId(used: Iterable<string>, prefix: string): string {
  const set = new Set(used)
  for (let i = 1; ; i++) {
    const id = `${prefix}${i}`
    if (!set.has(id)) return id
  }
}

/** Unique pad id not used in the song yet. */
export function newPadId(song: Song): string {
  return uniqueId([...song.pads.map((p) => p.id), ...song.tracks.map((t) => t.id)], 'pad')
}

/** Unique synth track id (pads and tracks share one id space to keep json keys unambiguous). */
export function newTrackId(song: Song): string {
  return uniqueId([...song.pads.map((p) => p.id), ...song.tracks.map((t) => t.id)], 'synth')
}

export function newPatternId(song: Song): string {
  return uniqueId(
    song.patterns.map((p) => p.id),
    'pattern',
  )
}

export function newClipId(song: Song): string {
  return uniqueId(
    song.arrangement.clips.map((c) => c.id),
    'clip',
  )
}
