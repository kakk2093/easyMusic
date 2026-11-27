import { AudioEngine } from '../audio/engine'
import { swingOffset } from '../audio/mixTypes'
import { encodeWav, peakDb } from '../audio/wav'
import { playRange, slicesAt } from './arrangement'
import { mixParamsFor } from './mixParams'
import { playStep } from './playback'
import type { Song } from './types'

/** Silence rendered before the song so mixer settings settle; cut from the file. */
const PRE_ROLL = 0.1

export interface RenderResult {
  wav: ArrayBuffer
  seconds: number
  peakDb: number
}

/**
 * Render what Song mode plays (the loop region or the whole timeline) to a
 * WAV file, faster than real time, with an OfflineAudioContext. Uses the same
 * engine, mixer and step logic as live playback, plus a tail for reverb / delay.
 *
 * @param samples decoded pad buffers of the live engine (AudioBuffers work in any context)
 */
export async function renderSongToWav(
  song: Song,
  samples: (padId: string) => AudioBuffer | undefined,
  options: { sampleRate?: number; tailSeconds?: number } = {},
): Promise<RenderResult> {
  const sampleRate = options.sampleRate ?? 44100
  const tail = options.tailSeconds ?? 3
  const range = playRange(song)
  const steps = range.end - range.start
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
    playStep(engine, song, slicesAt(song, range.start + i), time, stepDuration)
  }

  const buffer = await ctx.startRendering()
  const from = Math.round(PRE_ROLL * sampleRate)
  return { wav: encodeWav(buffer, from), seconds, peakDb: peakDb(buffer, from) }
}
