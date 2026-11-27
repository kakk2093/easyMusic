import { BUILTIN_DRUMS, BUILTIN_LABELS } from '../audio/drumSynth'
import { SONG_FORMAT, SONG_VERSION, type Pad, type SampleRef, type Song } from './types'

export function makePad(id: string, name: string, sample: SampleRef): Pad {
  return { id, name, sample, volume: -3, pitch: 0, decay: 4, pan: 0, mute: false, solo: false }
}

export function emptySteps(length: number): number[] {
  return new Array<number>(length).fill(0)
}

/** Parse a "x...x..." string into velocities: X = 1, x = 0.8, o = 0.5, anything else = 0. */
function parseRow(s: string): number[] {
  return [...s].map((c) => (c === 'X' ? 1 : c === 'x' ? 0.8 : c === 'o' ? 0.5 : 0))
}

/** New song: the eight built-in drums and a simple house groove, so Play sounds right away. */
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
  return {
    format: SONG_FORMAT,
    version: SONG_VERSION,
    bpm: 124,
    pads,
    patterns: [{ id: 'main', name: 'Pattern 1', length: 16, steps }],
  }
}

/** Unique pad id not used in the song yet. */
export function newPadId(song: Song): string {
  const used = new Set(song.pads.map((p) => p.id))
  for (let i = 1; ; i++) {
    const id = `pad${i}`
    if (!used.has(id)) return id
  }
}
