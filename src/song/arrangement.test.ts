import { describe, expect, it } from 'vitest'
import { playRange, positionLabel, slicesAt, songEnd } from './arrangement'
import { createDefaultSong } from './defaults'
import type { Song } from './types'

function twoPatternSong(): Song {
  const song = createDefaultSong()
  const b = { ...structuredClone(song.patterns[0]), id: 'b', name: 'B', length: 32 }
  song.patterns.push(b)
  song.arrangement = {
    clips: [
      { id: 'c1', pattern: 'main', lane: 0, start: 0, length: 40 }, // 16-step pattern repeated 2.5 times
      { id: 'c2', pattern: 'b', lane: 1, start: 32, length: 32 },
    ],
    loop: null,
  }
  return song
}

describe('arrangement', () => {
  it('finds the song end and rounds the play range to whole bars', () => {
    const song = twoPatternSong()
    expect(songEnd(song)).toBe(64)
    expect(playRange(song)).toEqual({ start: 0, end: 64 })
    song.arrangement.clips[1].length = 20 // ends at 52 -> 64
    expect(playRange(song)).toEqual({ start: 0, end: 64 })
    song.arrangement.loop = { start: 16, end: 48 }
    expect(playRange(song)).toEqual({ start: 16, end: 48 })
    song.arrangement = { clips: [], loop: null }
    expect(playRange(song)).toEqual({ start: 0, end: 16 })
  })

  it('maps song steps to pattern steps, repeating and overlapping clips', () => {
    const song = twoPatternSong()
    const at = (step: number) => slicesAt(song, step).map((s) => `${s.pattern.id}@${s.step}`)
    expect(at(0)).toEqual(['main@0'])
    expect(at(17)).toEqual(['main@1']) // second repeat
    expect(at(33)).toEqual(['main@1', 'b@1']) // both clips play
    expect(at(39)).toEqual(['main@7', 'b@7'])
    expect(at(40)).toEqual(['b@8']) // clip 1 cut after 2.5 repeats
    expect(at(64)).toEqual([])
  })

  it('formats positions as bar.beat.step', () => {
    expect(positionLabel(0)).toBe('1.1.1')
    expect(positionLabel(21)).toBe('2.2.2')
    expect(positionLabel(-1)).toBe('1.1.1')
  })
})
