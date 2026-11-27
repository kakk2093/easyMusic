import { AudioEngine } from '../audio/engine'
import { Transport } from '../audio/transport'
import type { MixParams } from '../audio/mixer'
import { swingOffset } from '../audio/mixTypes'
import type { Song } from '../song/types'
import { Store } from './store'
import { SampleLibrary } from './samples'

/**
 * Application singletons. Audio lives here, outside React: components only
 * call methods and subscribe to the store / transport.
 */
export const engine = new AudioEngine()
export const store = new Store()
export const samples = new SampleLibrary(engine, store)
export const transport = new Transport(engine, () => store.getState().song)

/** Translate the song into mixer settings for the audio engine. */
export function mixParamsFor(song: Song): MixParams {
  const anySolo = song.pads.some((p) => p.solo) || song.tracks.some((t) => t.solo)
  const tracks: MixParams['tracks'] = {}
  for (const t of song.tracks) {
    tracks[t.id] = {
      volume: t.volume,
      pan: t.pan,
      audible: !t.mute && (!anySolo || t.solo),
      fx: t.fx,
      sends: t.sends,
      sidechain: t.sidechain,
    }
  }
  const m = song.mixer
  return {
    stepDuration: 60 / song.bpm / 4,
    master: m.master,
    reverb: m.reverb,
    delay: m.delay,
    drums: { ...m.drums, audible: !m.drums.mute, sends: { reverb: 0, delay: 0 } },
    tracks,
    pads: Object.fromEntries(song.pads.map((p) => [p.id, p.sends])),
  }
}

// Keep the engine in sync with the store.
let lastSong: Song | null = null

function syncEngine(): void {
  const song = store.getState().song
  if (song === lastSong) return
  const prev = lastSong
  lastSong = song
  if (song.bpm !== prev?.bpm) transport.setBpm(song.bpm)
  const length = song.patterns[0]?.length ?? 16
  if (length !== prev?.patterns[0]?.length) transport.setLength(length)
  if (song.swing !== prev?.swing) transport.setSwing(swingOffset(song.swing))
  if (song.mixer !== prev?.mixer || song.tracks !== prev?.tracks || song.pads !== prev?.pads || song.bpm !== prev?.bpm) {
    engine.setMix(mixParamsFor(song))
    engine.retainSynths(song.tracks.map((t) => t.id))
  }
}
syncEngine()
store.subscribe(syncEngine)

void samples.loadAll(store.getState().song, async () => null)

if (import.meta.env.DEV) {
  // Handles for debugging and timing checks from the browser console.
  Object.assign(window, { __easyMusic: { engine, store, samples, transport } })
}
