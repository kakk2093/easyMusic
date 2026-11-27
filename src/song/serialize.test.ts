import { describe, expect, it } from 'vitest'
import { createDefaultSong } from './defaults'
import { isSafeRelativePath, parseSong, SongParseError, songToJson } from './serialize'

describe('song.json', () => {
  it('round-trips the default song unchanged', () => {
    const song = createDefaultSong()
    const json = songToJson(song)
    expect(parseSong(json)).toEqual(song)
    expect(songToJson(parseSong(json))).toBe(json)
  })

  it('writes steps and samples on one line each', () => {
    const json = songToJson(createDefaultSong())
    expect(json).toContain('"kick": [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]')
    expect(json).toContain('"sample": { "builtin": "kick" }')
  })

  it('keeps file and url samples', () => {
    const song = createDefaultSong()
    song.pads[0].sample = { file: 'samples/my kick.wav' }
    song.pads[1].sample = { url: 'https://example.com/snare.wav' }
    song.pads[2].sample = null
    const back = parseSong(songToJson(song))
    expect(back.pads[0].sample).toEqual({ file: 'samples/my kick.wav' })
    expect(back.pads[1].sample).toEqual({ url: 'https://example.com/snare.wav' })
    expect(back.pads[2].sample).toBeNull()
  })

  it('clamps out-of-range values and fills missing steps', () => {
    const song = parseSong(
      JSON.stringify({
        format: 'easymusic-song',
        version: 1,
        bpm: 999,
        pads: [{ id: 'a', volume: 50, pitch: -100, sample: { builtin: 'kick' } }],
        patterns: [{ length: 16, steps: { a: [1, 2, -1] } }],
      }),
    )
    expect(song.bpm).toBe(300)
    expect(song.pads[0].volume).toBe(6)
    expect(song.pads[0].pitch).toBe(-24)
    expect(song.patterns[0].steps.a).toEqual([1, 1, 0, ...new Array(13).fill(0)])
  })

  it('rejects foreign files, newer versions and unsafe sample paths', () => {
    expect(() => parseSong('{"format":"x"}')).toThrow(SongParseError)
    expect(() => parseSong('not json')).toThrow(SongParseError)
    expect(() => parseSong('{"format":"easymusic-song","version":99,"pads":[]}')).toThrow(/version/)
    expect(() =>
      parseSong('{"format":"easymusic-song","version":1,"pads":[{"id":"a","sample":{"file":"../x.wav"}}]}'),
    ).toThrow(/relative/)
    expect(isSafeRelativePath('samples/a.wav')).toBe(true)
    expect(isSafeRelativePath('C:/a.wav')).toBe(false)
    expect(isSafeRelativePath('/etc/a.wav')).toBe(false)
  })
})
