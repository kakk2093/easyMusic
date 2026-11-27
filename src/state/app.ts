import { AudioEngine } from '../audio/engine'
import { Transport } from '../audio/transport'
import { swingOffset } from '../audio/mixTypes'
import type { Song } from '../song/types'
import { mixParamsFor } from '../song/mixParams'
import { Store } from './store'
import { Ai } from './ai'
import { Library } from './library'
import { SampleLibrary } from './samples'
import { Slicer } from './slicer'

/**
 * Application singletons. Audio lives here, outside React: components only
 * call methods and subscribe to the store / transport.
 */
export const engine = new AudioEngine()
export const store = new Store()
export const samples = new SampleLibrary(engine, store)
export const library = new Library()
export const slicer = new Slicer(engine, store, samples)
export const ai = new Ai(library, store)
/** Song as played: with "listen with draft" on, the draft's pattern sounds as if accepted. */
let previewCache: { song: Song; draft: unknown; on: boolean; out: Song } | null = null
function playedSong(): Song {
  const s = store.getState()
  if (!s.draft || !s.draftPreview) return s.song
  if (previewCache && previewCache.song === s.song && previewCache.draft === s.draft && previewCache.on) return previewCache.out
  const out = { ...s.song, patterns: s.song.patterns.map((p) => store.previewPattern(p)) }
  previewCache = { song: s.song, draft: s.draft, on: true, out }
  return out
}

export const transport = new Transport(engine, () => {
  const s = store.getState()
  return { song: playedSong(), mode: s.playMode, patternId: s.currentPatternId }
})

// Keep the engine in sync with the store.
let lastSong: Song | null = null
let lastLoopKey = ''

function syncEngine(): void {
  const state = store.getState()
  const song = state.song
  // Loop length depends on mode, edited pattern and timeline.
  const loopKey = `${state.playMode}:${Transport.loopLength({ song, mode: state.playMode, patternId: state.currentPatternId })}`
  if (loopKey !== lastLoopKey) {
    lastLoopKey = loopKey
    transport.refreshLength()
  }
  if (song === lastSong) return
  const prev = lastSong
  lastSong = song
  if (song.bpm !== prev?.bpm) transport.setBpm(song.bpm)
  if (song.swing !== prev?.swing) transport.setSwing(swingOffset(song.swing))
  if (song.mixer !== prev?.mixer || song.tracks !== prev?.tracks || song.pads !== prev?.pads || song.bpm !== prev?.bpm) {
    engine.setMix(mixParamsFor(song))
    engine.retainSynths(song.tracks.map((t) => t.id))
  }
}
syncEngine()
store.subscribe(syncEngine)

void samples.loadAll(store.getState().song, async () => null)
void library.restore()
void ai.check()

if (import.meta.env.DEV) {
  // Handles for debugging and timing checks from the browser console.
  Object.assign(window, { __easyMusic: { engine, store, samples, transport, library, slicer, ai } })
}
