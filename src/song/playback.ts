import type { AudioEngine } from '../audio/engine'
import type { Slice } from './arrangement'
import type { Song } from './types'

/**
 * Schedule everything that sounds at one step: drum hits, synth notes that
 * start there, and the sidechain duck. Shared by the live transport and the
 * offline WAV render, so both play exactly the same way.
 *
 * @param slices   patterns playing at this step (one in Pattern mode, any number in Song mode)
 * @param time     audio time of the step (swing already applied)
 */
export function playStep(engine: AudioEngine, song: Song, slices: Slice[], time: number, stepDuration: number): void {
  if (slices.length === 0) return
  const trigger = song.mixer.sidechainSource
  const anySolo = song.pads.some((p) => p.solo) || song.tracks.some((t) => t.solo)

  // Sidechain: hits of the trigger pad duck the channels that ask for it
  // (even when the trigger pad is muted: a silent "ghost kick" can pump).
  if (trigger && slices.some((s) => (s.pattern.steps[trigger]?.[s.step] ?? 0) > 0)) engine.mixer.duckAt(time)

  for (const pad of song.pads) {
    if (pad.mute || (anySolo && !pad.solo)) continue
    // Two clips hitting the same pad at once play it once, at the louder velocity.
    let velocity = 0
    for (const s of slices) velocity = Math.max(velocity, s.pattern.steps[pad.id]?.[s.step] ?? 0)
    if (velocity > 0) engine.playVoice(pad, time, velocity)
  }

  for (const track of song.tracks) {
    if (track.mute || (anySolo && !track.solo)) continue
    for (const s of slices) {
      for (const note of s.pattern.notes[track.id] ?? []) {
        if (note.start !== s.step) continue
        engine.playSynthNote(track.id, track.synth, note.pitch, time, note.length * stepDuration, note.velocity)
      }
    }
  }
}
