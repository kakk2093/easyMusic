import type { MixParams } from '../audio/mixer'
import type { Song } from './types'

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
