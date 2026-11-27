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

  it('writes notes and synth sections on one line each', () => {
    const json = songToJson(createDefaultSong())
    expect(json).toContain('{ "start": 2, "length": 2, "pitch": 33, "velocity": 0.8 }')
    expect(json).toContain('"ampEnv": { "a": 0.003, "d": 0.25, "s": 0.5, "r": 0.06 }')
    expect(json).toContain('"key": { "root": "A", "scale": "minor" }')
  })

  it('opens version 1 files (no key, tracks or notes)', () => {
    const song = parseSong(
      JSON.stringify({
        format: 'easymusic-song',
        version: 1,
        bpm: 128,
        pads: [{ id: 'kick', sample: { builtin: 'kick' } }],
        patterns: [{ length: 16, steps: { kick: [1] } }],
      }),
    )
    expect(song.version).toBe(5)
    expect(song.key).toEqual({ root: 'A', scale: 'minor' })
    expect(song.tracks).toEqual([])
    expect(song.patterns[0].notes).toEqual({})
  })

  it('cleans up bad notes and synth values', () => {
    const song = parseSong(
      JSON.stringify({
        format: 'easymusic-song',
        version: 2,
        key: { root: 'H', scale: 'weird' },
        pads: [],
        tracks: [{ id: 's', synth: { filter: { cutoff: 1e9, type: 'nope' }, osc1: { wave: 'noise', octave: 9 } } }],
        patterns: [
          {
            length: 16,
            notes: { s: [{ start: 15, length: 8, pitch: 200 }, { pitch: 60 }, { start: -3, length: 1, pitch: 60, velocity: 5 }] },
          },
        ],
      }),
    )
    expect(song.key).toEqual({ root: 'A', scale: 'minor' })
    const synth = song.tracks[0].synth
    expect(synth.filter.cutoff).toBe(20000)
    expect(synth.filter.type).toBe('lowpass')
    expect(synth.osc1.wave).toBe('sawtooth')
    expect(synth.osc1.octave).toBe(3)
    expect(song.patterns[0].notes.s).toEqual([
      { start: 15, length: 1, pitch: 127, velocity: 0.8 },
      { start: 0, length: 1, pitch: 60, velocity: 1 },
    ])
  })

  it('rejects a track id that clashes with a pad id', () => {
    expect(() =>
      parseSong('{"format":"easymusic-song","version":2,"pads":[{"id":"a"}],"tracks":[{"id":"a"}]}'),
    ).toThrow(/Duplicate/)
  })

  it('opens version 2 files with a neutral mixer and the kick as sidechain trigger', () => {
    const song = parseSong(
      JSON.stringify({
        format: 'easymusic-song',
        version: 2,
        bpm: 128,
        pads: [{ id: 'kick', sample: { builtin: 'kick' } }],
        tracks: [{ id: 'bass', synth: {} }],
        patterns: [{ length: 16 }],
      }),
    )
    expect(song.version).toBe(5)
    expect(song.swing).toBe(50)
    expect(song.mixer.sidechainSource).toBe('kick')
    expect(song.mixer.master.volume).toBe(-3)
    expect(song.pads[0].sends).toEqual({ reverb: 0, delay: 0 })
    expect(song.tracks[0]).toMatchObject({ fx: [], sends: { reverb: 0, delay: 0 }, sidechain: { amount: 0 } })
  })

  it('round-trips mixer, effects, sends and swing', () => {
    const song = createDefaultSong()
    song.swing = 62
    song.tracks[0].fx = [
      { id: 'fx1', type: 'eq', on: true, low: 3, mid: -2, midFreq: 800, high: 1.5 },
      { id: 'fx2', type: 'distortion', on: false, drive: 0.7, tone: 4000, mix: 0.4 },
    ]
    song.mixer.master.fx = [{ id: 'fx1', type: 'compressor', on: true, threshold: -12, ratio: 3, attack: 0.02, release: 0.2, makeup: 2 }]
    song.mixer.delay.pingPong = false
    const json = songToJson(song)
    expect(parseSong(json)).toEqual(song)
    // Effects are written one per line.
    expect(json).toContain('{ "id": "fx1", "type": "eq", "on": true, "low": 3, "mid": -2, "midFreq": 800, "high": 1.5 }')
  })

  it('drops a sidechain trigger that is not a pad', () => {
    const song = parseSong(
      '{"format":"easymusic-song","version":3,"pads":[{"id":"a"}],"mixer":{"sidechainSource":"ghost"}}',
    )
    expect(song.mixer.sidechainSource).toBeNull()
  })

  it('gives pre-v4 songs a timeline with the first pattern over four bars', () => {
    const song = parseSong('{"format":"easymusic-song","version":3,"pads":[{"id":"kick"}],"patterns":[{"id":"p","length":16}]}')
    expect(song.arrangement).toEqual({ clips: [{ id: 'clip1', pattern: 'p', lane: 0, start: 0, length: 64 }], loop: null })
  })

  it('keeps valid clips and drops clips of unknown patterns', () => {
    const song = parseSong(
      JSON.stringify({
        format: 'easymusic-song',
        version: 4,
        pads: [],
        patterns: [{ id: 'a', length: 16 }],
        arrangement: {
          clips: [
            { id: 'x', pattern: 'a', lane: 99, start: 32 },
            { id: 'y', pattern: 'ghost', lane: 0, start: 0, length: 16 },
            { id: 'x', pattern: 'a', lane: 0, start: -5, length: 0 },
          ],
          loop: { start: 32, end: 16 },
        },
      }),
    )
    expect(song.arrangement.clips).toEqual([
      { id: 'x', pattern: 'a', lane: 7, start: 32, length: 16 },
      { id: 'x_', pattern: 'a', lane: 0, start: 0, length: 1 },
    ])
    expect(song.arrangement.loop).toBeNull()
  })

  it('keeps slice regions and drops invalid ones', () => {
    const song = createDefaultSong()
    song.pads[0].region = { start: 0.123456, end: 0.5 }
    const back = parseSong(songToJson(song))
    expect(back.pads[0].region).toEqual({ start: 0.12346, end: 0.5 })
    expect(back.pads[1].region).toBeNull()
    const bad = parseSong(
      '{"format":"easymusic-song","version":5,"pads":[{"id":"a","region":{"start":1,"end":0.5}},{"id":"b","region":{"start":"x"}}]}',
    )
    expect(bad.pads.map((p) => p.region)).toEqual([null, null])
  })
})
