import type { SongKey } from '../music/scale'
import type { Note } from '../song/types'
import { between, rng } from './random'
import { chordAt, chordVoicing } from './theory'

export const CHORD_RHYTHMS = {
  sustain: 'Held (pads)',
  stabs: 'Offbeat stabs (house)',
  pumping: 'Pumping 8ths',
  syncopated: 'Syncopated',
  arp: 'Arpeggio 16ths',
} as const

export type ChordRhythm = keyof typeof CHORD_RHYTHMS

export interface ChordOptions {
  degrees: number[]
  rhythm: ChordRhythm
  /** 3 = triads, 4 = seventh chords. */
  size: 3 | 4
  seed: number
  /** Average pitch of the voicing (60 = C4). */
  center?: number
}

/** Hits (start, length) inside one chord span. */
function hits(rhythm: ChordRhythm, span: number): [number, number][] {
  const out: [number, number][] = []
  switch (rhythm) {
    case 'sustain':
      out.push([0, span])
      break
    case 'stabs':
      for (let s = 2; s < span; s += 4) out.push([s, 1])
      break
    case 'pumping':
      for (let s = 0; s < span; s += 2) out.push([s, 1])
      break
    case 'syncopated':
      for (const s of [0, 3, 6, 10, 12]) if (s < span) out.push([s, s === 12 ? Math.min(4, span - s) : 2])
      break
    case 'arp':
      for (let s = 0; s < span; s++) out.push([s, 1])
      break
  }
  return out
}

/** Chords of a progression for one pattern, voiced smoothly, in the song key. */
export function generateChords(key: SongKey, length: number, opts: ChordOptions): Note[] {
  const r = rng(opts.seed)
  const center = opts.center ?? 62
  const notes: Note[] = []
  let prev: number[] | null = null
  for (let start = 0; start < length; ) {
    const { index, span } = chordAt(opts.degrees, length, start)
    const voicing = chordVoicing(key, opts.degrees[index], opts.size, center, prev)
    prev = voicing
    hits(opts.rhythm, span).forEach(([s, len], i) => {
      const at = start + s
      if (at >= length) return
      const velocity = Math.round(between(r, 0.65, 0.85) * 100) / 100
      const l = Math.min(len, length - at)
      if (opts.rhythm === 'arp') {
        // Up through the chord, an octave higher every other cycle.
        const p = voicing[i % voicing.length] + (Math.floor(i / voicing.length) % 2) * 12
        notes.push({ start: at, length: l, pitch: p, velocity })
      } else {
        for (const p of voicing) notes.push({ start: at, length: l, pitch: p, velocity })
      }
    })
    start += span
  }
  return notes
}
