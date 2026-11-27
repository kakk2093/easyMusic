import { AudioEngine } from '../audio/engine'
import { Transport } from '../audio/transport'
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

// Keep engine settings in sync with the store.
let lastBpm = NaN
let lastMaster = NaN
let lastLength = NaN
let lastTracks: Song['tracks'] | null = null
let lastPads: Song['pads'] | null = null

function syncEngine(): void {
  const s = store.getState()
  const song = s.song
  if (song.bpm !== lastBpm) {
    lastBpm = song.bpm
    transport.setBpm(lastBpm)
  }
  const length = song.patterns[0]?.length ?? 16
  if (length !== lastLength) {
    lastLength = length
    transport.setLength(length)
  }
  if (s.masterVolume !== lastMaster) {
    lastMaster = s.masterVolume
    engine.setMasterVolume(lastMaster)
  }
  // Synth buses: volume, pan, mute/solo (solo is shared with drum pads).
  if (song.tracks !== lastTracks || song.pads !== lastPads) {
    lastTracks = song.tracks
    lastPads = song.pads
    const anySolo = song.pads.some((p) => p.solo) || song.tracks.some((t) => t.solo)
    for (const t of song.tracks) engine.setSynthMix(t.id, t.volume, t.pan, !t.mute && (!anySolo || t.solo))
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
