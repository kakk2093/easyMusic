import { AudioEngine } from '../audio/engine'
import { Transport } from '../audio/transport'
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
let lastBpm = store.getState().song.bpm
let lastMaster = store.getState().masterVolume
engine.setMasterVolume(lastMaster)
store.subscribe(() => {
  const s = store.getState()
  if (s.song.bpm !== lastBpm) {
    lastBpm = s.song.bpm
    transport.setBpm(lastBpm)
  }
  if (s.masterVolume !== lastMaster) {
    lastMaster = s.masterVolume
    engine.setMasterVolume(lastMaster)
  }
})

void samples.loadAll(store.getState().song, async () => null)

if (import.meta.env.DEV) {
  // Handles for debugging and timing checks from the browser console.
  Object.assign(window, { __easyMusic: { engine, store, samples, transport } })
}
