import { describe, expect, it } from 'vitest'
import { inScale, type SongKey } from '../music/scale'
import { createDefaultSong, makePad } from '../song/defaults'
import { generateBass, BASS_STYLES, type BassStyle } from './bass'
import { generateChords, CHORD_RHYTHMS, type ChordRhythm } from './chords'
import { applyDraft, cellDiff, diffNotes, mergeNotes, mergeRow, summarize, type Draft } from './draft'
import { generateDrums, GENRES, type GenreId } from './drums'
import { padsByRole, roleOf } from './roles'
import { chordVoicing, degreePitch, PROGRESSIONS, rootNear } from './theory'
import { varyDrums, varyNotes, DRUM_VARIATIONS, NOTE_VARIATIONS, type DrumVariation, type NoteVariation } from './variations'

const aMinor: SongKey = { root: 'A', scale: 'minor' }

describe('roles', () => {
  it('knows built-in pads and guesses from names', () => {
    const song = createDefaultSong()
    expect(padsByRole(song.pads)).toMatchObject({ kick: 'kick', snare: 'snare', hat: 'hat', openhat: 'openhat' })
    expect(roleOf(makePad('a', 'BD_909 tight', { file: 'x.wav' }))).toBe('kick')
    expect(roleOf(makePad('b', 'Open HH', { file: 'x.wav' }))).toBe('openhat')
    expect(roleOf(makePad('c', 'shaker loop', { file: 'x.wav' }))).toBe('perc')
    expect(roleOf(makePad('d', 'vox', { file: 'x.wav' }))).toBeNull()
  })
})

describe('theory', () => {
  it('finds scale degrees and bass roots', () => {
    expect(degreePitch(aMinor, 0, 57)).toBe(57) // A3
    expect(degreePitch(aMinor, 2, 57)).toBe(60) // C4
    expect(degreePitch(aMinor, 7, 57)).toBe(69)
    expect(rootNear(aMinor, 0, 28)).toBe(33) // A1
    expect(rootNear(aMinor, 5, 28)).toBe(29) // F1
  })

  it('builds chords in the key, voiced close to each other', () => {
    const am = chordVoicing(aMinor, 0, 3, 60, null)
    expect(am.map((p) => p % 12).sort()).toEqual([0, 4, 9]) // A C E
    const f = chordVoicing(aMinor, 5, 3, 60, am)
    expect(f.map((p) => p % 12).sort()).toEqual([0, 5, 9]) // F A C
    expect(Math.abs(f[0] - am[0])).toBeLessThanOrEqual(5)
  })
})

describe('drum helper', () => {
  const song = createDefaultSong()
  it.each(Object.keys(GENRES) as GenreId[])('%s: deterministic, right length, kick on the downbeat', (genre) => {
    const a = generateDrums(genre, song.pads, 32, { density: 0.5, seed: 3, fill: true })
    const b = generateDrums(genre, song.pads, 32, { density: 0.5, seed: 3, fill: true })
    expect(a).toEqual(b)
    expect(a.steps.kick).toHaveLength(32)
    expect(a.steps.kick[0]).toBeGreaterThan(0)
    expect(a.steps.kick[16]).toBeGreaterThan(0)
  })

  it('higher density adds optional hits; missing roles are reported', () => {
    const count = (d: number) =>
      Object.values(generateDrums('house', song.pads, 16, { density: d, seed: 1, fill: false }).steps)
        .flat()
        .filter((v) => v > 0).length
    expect(count(1)).toBeGreaterThan(count(0))
    const onlyKick = generateDrums('house', [song.pads[0]], 16, { density: 1, seed: 1, fill: false })
    expect(Object.keys(onlyKick.steps)).toEqual(['kick'])
    expect(onlyKick.missing).toContain('hat')
  })
})

describe('bass and chord helpers', () => {
  const degrees = PROGRESSIONS[0].degrees
  it.each(Object.keys(BASS_STYLES) as BassStyle[])('bass %s stays in key and inside the pattern', (style) => {
    const notes = generateBass(aMinor, 32, { style, degrees, density: 0.7, seed: 5, kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] })
    expect(notes.length).toBeGreaterThan(0)
    for (const n of notes) {
      expect(inScale(n.pitch, aMinor)).toBe(true)
      expect(n.start + n.length).toBeLessThanOrEqual(32)
      expect(n.pitch).toBeGreaterThanOrEqual(28)
    }
  })

  it('808 bass starts on the kicks', () => {
    const kick = new Array(16).fill(0)
    kick[0] = kick[7] = kick[10] = 1
    expect(generateBass(aMinor, 16, { style: 'kick', degrees: [0], density: 0.5, seed: 1, kick }).map((n) => n.start)).toEqual([0, 7, 10])
  })

  it.each(Object.keys(CHORD_RHYTHMS) as ChordRhythm[])('chords %s are in key and follow the progression', (rhythm) => {
    const notes = generateChords(aMinor, 64, { degrees, rhythm, size: 3, seed: 2 })
    expect(notes.every((n) => inScale(n.pitch, aMinor))).toBe(true)
    // Second chord (VI = F) starts at step 16.
    const at16 = notes.filter((n) => n.start >= 16 && n.start < 32).map((n) => n.pitch % 12)
    expect(new Set(at16)).toEqual(new Set([5, 9, 0]))
  })
})

describe('variations', () => {
  const song = createDefaultSong()
  const pattern = song.patterns[0]
  it.each(Object.keys(DRUM_VARIATIONS) as DrumVariation[])('drums %s keeps the kick on the beat', (kind) => {
    const rows = varyDrums(kind, pattern, song.pads, 1, 9)
    for (const s of [0, 4, 8]) expect(rows.kick[s]).toBeGreaterThan(0)
    expect(rows.kick).toHaveLength(16)
  })

  it.each(Object.keys(NOTE_VARIATIONS) as NoteVariation[])('notes %s stay in key', (kind) => {
    const notes = varyNotes(kind, pattern.notes.bass, aMinor, 16, 1, 4)
    expect(notes.every((n) => inScale(n.pitch, aMinor))).toBe(true)
    expect(notes.every((n) => n.start + n.length <= 16)).toBe(true)
  })
})

describe('draft', () => {
  it('diffs cells and notes', () => {
    expect(cellDiff(0, 0.8)).toBe('add')
    expect(cellDiff(0.8, 0)).toBe('remove')
    expect(cellDiff(0.8, 0.5)).toBe('change')
    expect(cellDiff(0.5, 0.5)).toBeNull()
    const a = { start: 0, length: 2, pitch: 33, velocity: 0.8 }
    const b = { start: 4, length: 2, pitch: 33, velocity: 0.8 }
    const d = diffNotes([a, b], [{ ...a, length: 4 }, { start: 8, length: 1, pitch: 36, velocity: 0.8 }])
    expect(d.added).toHaveLength(1)
    expect([...d.removed]).toEqual([1])
    expect([...d.changed]).toEqual([0])
  })

  it('merging never removes the author’s notes', () => {
    expect(mergeRow([1, 0, 0.5, 0], [0, 0.7, 0.9, 0])).toEqual([1, 0.7, 0.5, 0])
    const mine = [{ start: 0, length: 2, pitch: 33, velocity: 0.8 }]
    expect(mergeNotes(mine, [{ start: 0, length: 4, pitch: 33, velocity: 1 }])).toEqual(mine)
  })

  it('applies and summarizes a draft', () => {
    const song = createDefaultSong()
    const p = song.patterns[0]
    const draft: Draft = { label: 't', patternId: p.id, steps: { snare: mergeRow(p.steps.snare, [0, 0, 0, 0, 1]) }, notes: { bass: [] } }
    expect(summarize(p, draft)).toEqual({ add: 1, remove: 4, change: 0 })
    const applied = applyDraft(p, draft)
    expect(applied.steps.snare[4]).toBe(1)
    expect(applied.notes.bass).toEqual([])
    expect(applied.steps.kick).toBe(p.steps.kick)
  })
})
