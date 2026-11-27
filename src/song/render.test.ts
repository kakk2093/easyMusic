import { describe, expect, it } from 'vitest'
import { createDefaultSong } from './defaults'
import { isolate } from './render'

describe('resample isolation', () => {
  it('keeps only the drums, or only one track, and clears solos', () => {
    const song = createDefaultSong()
    song.pads[0].solo = true
    const drums = isolate(song, 'drums')
    expect(drums.tracks.every((t) => t.mute)).toBe(true)
    expect(drums.pads.every((p) => !p.mute && !p.solo)).toBe(true)
    const bass = isolate(song, { track: 'bass' })
    expect(bass.pads.every((p) => p.mute)).toBe(true)
    expect(bass.tracks.find((t) => t.id === 'bass')?.mute).toBe(false)
    expect(isolate(song, 'all')).toBe(song)
  })

  it('keeps a pad muted by the author muted', () => {
    const song = createDefaultSong()
    song.pads[1].mute = true
    expect(isolate(song, 'drums').pads[1].mute).toBe(true)
  })
})
