import { AudioEngine } from '../audio/engine'
import { swingOffset } from '../audio/mixTypes'
import { encodeWav, peakDb } from '../audio/wav'
import { playRange, slicesAt, type Slice } from './arrangement'
import { mixParamsFor } from './mixParams'
import { playStep } from './playback'
import type { Song } from './types'

/** Silence rendered before the music so mixer settings settle; cut from the result. */
const PRE_ROLL = 0.1

type SampleSource = (padId: string) => AudioBuffer | undefined

export interface RenderOptions {
  sampleRate?: number
  /** Extra seconds after the last step (reverb / delay tails). */
  tailSeconds?: number
}

/**
 * Render `steps` steps offline, faster than real time, with the same engine,
 * mixer and step logic as live playback. Returns the buffer without pre-roll.
 *
 * @param slicesFor what plays at step i (0-based from the start of the render)
 * @param samples   decoded pad buffers of the live engine (AudioBuffers work in any context)
 */
export async function renderSteps(
  song: Song,
  steps: number,
  slicesFor: (i: number) => Slice[],
  samples: SampleSource,
  options: RenderOptions = {},
): Promise<AudioBuffer> {
  const sampleRate = options.sampleRate ?? 44100
  const tail = options.tailSeconds ?? 0
  const stepDuration = 60 / song.bpm / 4
  const swing = swingOffset(song.swing)
  const seconds = steps * stepDuration + tail

  const ctx = new OfflineAudioContext({
    numberOfChannels: 2,
    length: Math.ceil((PRE_ROLL + seconds) * sampleRate),
    sampleRate,
  })
  const engine = new AudioEngine(ctx)
  for (const pad of song.pads) {
    const buf = samples(pad.id)
    if (buf) engine.setBuffer(pad.id, buf)
  }
  engine.setMix(mixParamsFor(song))
  for (let i = 0; i < steps; i++) {
    const time = PRE_ROLL + i * stepDuration + (i % 2 === 1 ? swing * stepDuration : 0)
    playStep(engine, song, slicesFor(i), time, stepDuration)
  }
  const rendered = await ctx.startRendering()

  // Cut the pre-roll.
  const from = Math.round(PRE_ROLL * sampleRate)
  const length = Math.max(1, Math.round(seconds * sampleRate))
  const out = new AudioBuffer({ numberOfChannels: 2, length, sampleRate })
  for (let c = 0; c < 2; c++) out.copyToChannel(rendered.getChannelData(c).subarray(from, from + length), c)
  return out
}

export interface RenderResult {
  wav: ArrayBuffer
  seconds: number
  peakDb: number
}

/**
 * Render what Song mode plays (the loop region or the whole timeline) to a
 * 24-bit WAV, with a 3 s tail for reverb and delay.
 */
export async function renderSongToWav(song: Song, samples: SampleSource, options: RenderOptions = {}): Promise<RenderResult> {
  const range = playRange(song)
  const buffer = await renderSteps(song, range.end - range.start, (i) => slicesAt(song, range.start + i), samples, {
    tailSeconds: 3,
    ...options,
  })
  return { wav: encodeWav(buffer), seconds: buffer.duration, peakDb: peakDb(buffer) }
}

/** What to keep when resampling a pattern. */
export type ResampleSource = 'all' | 'drums' | { track: string }

/** Song copy where only the chosen source sounds (mute / solo rewritten). */
export function isolate(song: Song, source: ResampleSource): Song {
  if (source === 'all') return song
  const keepDrums = source === 'drums'
  const keepTrack = typeof source === 'object' ? source.track : null
  return {
    ...song,
    pads: song.pads.map((p) => ({ ...p, solo: false, mute: p.mute || !keepDrums })),
    tracks: song.tracks.map((t) => ({ ...t, solo: false, mute: t.mute || t.id !== keepTrack })),
  }
}

/**
 * Bounce one pass of a pattern to audio ("resample"): exactly the pattern
 * length, so the result loops cleanly on a pad or in the slicer.
 */
export async function renderPattern(
  song: Song,
  patternId: string,
  source: ResampleSource,
  samples: SampleSource,
): Promise<AudioBuffer> {
  const pattern = song.patterns.find((p) => p.id === patternId) ?? song.patterns[0]
  const solo = isolate(song, source)
  return renderSteps(solo, pattern.length, (i) => [{ pattern, step: i, clipId: null }], samples)
}
