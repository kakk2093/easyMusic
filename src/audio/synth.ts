import { midiToFreq } from '../music/scale'
import { scheduleAdsr, timeConstant } from './envelope'
import type { SynthParams } from './synthParams'

/** Per-voice headroom so chords of several notes do not clip. */
const VOICE_GAIN = 0.28
const MAX_VOICES = 24

interface Voice {
  sources: AudioScheduledSourceNode[]
  amp: GainNode
  start: number
  /** Time when the voice is stopped (end of release). */
  stopAt: number
}

/**
 * One synth track: a polyphonic (or mono with glide) subtractive synth built
 * from native Web Audio nodes, feeding its own gain + pan bus.
 *
 * Every note is a fresh node chain scheduled ahead with exact on/off times.
 * Per voice: osc1 + osc2 + sub -> filter (with envelope) -> amp (ADSR).
 */
export class SynthTrackNode {
  private readonly ctx: BaseAudioContext
  readonly bus: GainNode
  private readonly panner: StereoPannerNode
  private readonly voices = new Set<Voice>()
  /** Last scheduled note (mono mode). */
  private last: { pitch: number; end: number; voice: Voice } | null = null

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx
    this.bus = ctx.createGain()
    this.panner = ctx.createStereoPanner()
    this.bus.connect(this.panner).connect(destination)
  }

  setMix(gain: number, pan: number): void {
    const now = this.ctx.currentTime
    this.bus.gain.setTargetAtTime(gain, now, 0.01)
    this.panner.pan.setTargetAtTime(pan, now, 0.01)
  }

  /**
   * Schedule a note.
   * @param time     audio time of note-on
   * @param duration seconds the note is held (release comes after)
   * @param preview  audition from the UI: ignores mono / glide state
   */
  playNote(p: SynthParams, pitch: number, time: number, duration: number, velocity: number, preview = false): void {
    const ctx = this.ctx
    const t0 = Math.max(time, ctx.currentTime)
    const tOff = t0 + Math.max(duration, 0.005)

    let glideFrom: number | null = null
    if (p.mono && !preview && this.last) {
      const prev = this.last
      if (prev.voice.stopAt > t0) this.kill(prev.voice, t0)
      // Notes that touch or overlap glide (303 style).
      if (p.glide > 0 && prev.end >= t0 - 0.002) glideFrom = prev.pitch
    }

    const filter = ctx.createBiquadFilter()
    filter.type = p.filter.type
    filter.Q.value = p.filter.resonance
    const amp = ctx.createGain()
    amp.gain.value = 0
    filter.connect(amp).connect(this.bus)

    const nyquist = ctx.sampleRate / 2 - 100
    const clampHz = (hz: number) => Math.min(nyquist, Math.max(20, hz))
    const cutoff = clampHz(p.filter.cutoff * 2 ** (((pitch - 60) / 12) * p.filter.keyTrack))
    const cutoffPeak = clampHz(cutoff * 2 ** p.filter.envAmount)

    const ampEnd = scheduleAdsr(amp.gain, p.ampEnv, t0, tOff, 0, VOICE_GAIN * velocity)
    scheduleAdsr(filter.frequency, p.filterEnv, t0, tOff, cutoff, cutoffPeak)
    const stopAt = ampEnd + 0.02

    const sources: OscillatorNode[] = []
    const addOsc = (level: number, semitones: number, wave: OscillatorType, cents: number) => {
      if (level <= 0) return
      const o = ctx.createOscillator()
      o.type = wave
      const target = midiToFreq(pitch + semitones)
      if (glideFrom !== null) {
        o.frequency.setValueAtTime(midiToFreq(glideFrom + semitones), t0)
        o.frequency.exponentialRampToValueAtTime(target, t0 + p.glide)
      } else {
        o.frequency.setValueAtTime(target, t0)
      }
      if (p.pitchEnv.amount !== 0) {
        o.detune.setValueAtTime(cents + p.pitchEnv.amount * 100, t0)
        o.detune.setTargetAtTime(cents, t0, timeConstant(p.pitchEnv.decay))
      } else {
        o.detune.value = cents
      }
      const g = ctx.createGain()
      g.gain.value = level
      o.connect(g).connect(filter)
      o.start(t0)
      o.stop(stopAt)
      sources.push(o)
    }
    addOsc(p.osc1.level, p.osc1.octave * 12 + p.osc1.semi, p.osc1.wave, p.osc1.detune)
    addOsc(p.osc2.level, p.osc2.octave * 12 + p.osc2.semi, p.osc2.wave, p.osc2.detune)
    addOsc(p.sub, p.osc1.octave * 12 - 12, 'sine', 0)
    if (sources.length === 0) {
      filter.disconnect()
      amp.disconnect()
      return
    }

    const voice: Voice = { sources, amp, start: t0, stopAt }
    this.voices.add(voice)
    sources[0].onended = () => {
      this.voices.delete(voice)
      amp.disconnect()
      filter.disconnect()
    }
    if (this.voices.size > MAX_VOICES) {
      const oldest = this.voices.values().next().value
      if (oldest) this.kill(oldest, ctx.currentTime)
    }
    if (p.mono && !preview) this.last = { pitch, end: tOff, voice }
  }

  /** Quickly fade a voice out at `at` (or cancel it if it has not started yet). */
  private kill(voice: Voice, at: number): void {
    const t = Math.max(at, this.ctx.currentTime)
    if (t <= voice.start) {
      for (const s of voice.sources) s.stop(voice.start)
    } else {
      voice.amp.gain.cancelScheduledValues(t)
      voice.amp.gain.setTargetAtTime(0, t, 0.004)
      for (const s of voice.sources) s.stop(t + 0.03)
    }
    voice.stopAt = Math.min(voice.stopAt, t + 0.03)
  }

  /** Silence everything, including notes scheduled ahead (used on Stop). */
  stopAll(): void {
    const now = this.ctx.currentTime
    for (const v of this.voices) this.kill(v, now)
    this.last = null
  }

  dispose(): void {
    this.stopAll()
    this.panner.disconnect()
  }
}
