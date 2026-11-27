import { renderBuiltinDrum, type BuiltinDrum } from './drumSynth'
import { Mixer, type MixParams } from './mixer'
import { SynthTrackNode } from './synth'
import type { SynthParams } from './synthParams'

/** Parameters of a pad that affect playback (a subset of song Pad). */
export interface VoiceParams {
  id: string
  /** dB */
  volume: number
  /** semitones */
  pitch: number
  /** seconds */
  decay: number
  /** -1 .. 1 */
  pan: number
  /** Part of the buffer to play, seconds; null = all. */
  region?: { start: number; end: number } | null
}

export const dbToGain = (db: number) => (db <= -60 ? 0 : 10 ** (db / 20))

/**
 * Owns the audio context, the mixer and the decoded buffers of every pad.
 * Works on a live AudioContext or on an OfflineAudioContext (WAV export).
 * Knows nothing about React or the song structure.
 */
export class AudioEngine {
  readonly ctx: BaseAudioContext
  readonly mixer: Mixer
  private readonly limiter: DynamicsCompressorNode
  private readonly buffers = new Map<string, AudioBuffer>()
  private readonly builtinCache = new Map<BuiltinDrum, AudioBuffer>()
  private readonly synths = new Map<string, SynthTrackNode>()
  private preview: AudioBufferSourceNode | null = null

  constructor(ctx: BaseAudioContext = new AudioContext({ latencyHint: 'interactive' })) {
    this.ctx = ctx
    // Gentle safety limiter so stacked hits do not clip hard.
    this.limiter = this.ctx.createDynamicsCompressor()
    this.limiter.threshold.value = -3
    this.limiter.knee.value = 0
    this.limiter.ratio.value = 20
    this.limiter.attack.value = 0.002
    this.limiter.release.value = 0.1
    this.limiter.connect(this.ctx.destination)
    this.mixer = new Mixer(this.ctx, this.limiter)
  }

  /** Browsers start the context suspended until a user gesture. */
  async resume(): Promise<void> {
    if (this.ctx instanceof AudioContext && this.ctx.state !== 'running') await this.ctx.resume()
  }

  get now(): number {
    return this.ctx.currentTime
  }

  /** Output latency estimate, seconds (for syncing visuals with what is heard). */
  get outputLatency(): number {
    const ctx = this.ctx as Partial<AudioContext>
    return (ctx.outputLatency || 0) + (ctx.baseLatency || 0)
  }

  /** Apply all mixer settings (idempotent, cheap to call on every change). */
  setMix(params: MixParams): void {
    this.mixer.set(params)
  }

  builtinBuffer(name: BuiltinDrum): AudioBuffer {
    let buf = this.builtinCache.get(name)
    if (!buf) {
      const data = renderBuiltinDrum(name, this.ctx.sampleRate)
      buf = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate)
      buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0)
      this.builtinCache.set(name, buf)
    }
    return buf
  }

  /** Decode audio file bytes (wav, also mp3/ogg/flac if the browser supports them). */
  decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
    // decodeAudioData detaches its input, keep the caller's copy intact.
    return this.ctx.decodeAudioData(bytes.slice(0))
  }

  setBuffer(padId: string, buffer: AudioBuffer | null): void {
    if (buffer) this.buffers.set(padId, buffer)
    else this.buffers.delete(padId)
  }

  getBuffer(padId: string): AudioBuffer | undefined {
    return this.buffers.get(padId)
  }

  /**
   * Play a pad's buffer at audio time `time` (use `engine.now` to play immediately).
   * Each hit is a fresh, fire-and-forget node chain.
   */
  playVoice(params: VoiceParams, time: number, velocity = 1): void {
    const buffer = this.buffers.get(params.id)
    if (!buffer) return
    const gainValue = dbToGain(params.volume) * velocity
    if (gainValue <= 0) return

    const ctx = this.ctx
    const t = Math.max(time, ctx.currentTime)
    const src = ctx.createBufferSource()
    src.buffer = buffer
    const rate = 2 ** (params.pitch / 12)
    src.playbackRate.value = rate

    const amp = ctx.createGain()
    const panner = ctx.createStereoPanner()
    panner.pan.value = params.pan

    src.connect(amp).connect(panner).connect(this.mixer.padInput(params.id))
    src.onended = () => {
      src.disconnect()
      amp.disconnect()
      panner.disconnect()
    }
    // Region (slices): play part of the buffer. Fade the edges of a cut so it does not click.
    const offset = Math.min(params.region?.start ?? 0, buffer.duration)
    const regionEnd = Math.min(params.region?.end ?? buffer.duration, buffer.duration)
    const regionDur = Math.max(0.001, regionEnd - offset)
    const cutStart = offset > 0
    const cutEnd = regionEnd < buffer.duration - 1e-6

    // start() must come before stop(), or the browser throws.
    src.start(t, offset, regionDur)

    const length = regionDur / rate
    const attackEnd = t + (cutStart ? 0.002 : 0)
    if (cutStart) {
      amp.gain.setValueAtTime(0, t)
      amp.gain.linearRampToValueAtTime(gainValue, attackEnd)
    } else {
      amp.gain.setValueAtTime(gainValue, t)
    }
    if (params.decay < length) {
      // Hold briefly, then fade to silence over the decay time.
      amp.gain.setValueAtTime(gainValue, Math.max(attackEnd, t + params.decay * 0.1))
      amp.gain.exponentialRampToValueAtTime(0.0001, Math.max(attackEnd + 0.001, t + params.decay))
      src.stop(t + params.decay + 0.01)
    } else if (cutEnd) {
      const end = t + length
      amp.gain.setValueAtTime(gainValue, Math.max(attackEnd, end - 0.004))
      amp.gain.linearRampToValueAtTime(0, end)
    }
  }

  /** Play a buffer (or part of it) straight into the master, for previews. Stops the previous preview. */
  previewBuffer(buffer: AudioBuffer, region?: { start: number; end: number } | null): void {
    this.stopPreview()
    void this.resume().then(() => {
      const src = this.ctx.createBufferSource()
      src.buffer = buffer
      const gain = new GainNode(this.ctx, { gain: 0.8 })
      src.connect(gain).connect(this.mixer.master.input)
      const start = region?.start ?? 0
      const dur = Math.max(0.001, (region?.end ?? buffer.duration) - start)
      src.start(this.ctx.currentTime, start, dur)
      src.onended = () => {
        src.disconnect()
        gain.disconnect()
        if (this.preview === src) this.preview = null
      }
      this.preview = src
    })
  }

  stopPreview(): void {
    try {
      this.preview?.stop()
    } catch {
      // already stopped
    }
    this.preview = null
  }

  // ---------- synth tracks ----------

  private synth(trackId: string): SynthTrackNode {
    let node = this.synths.get(trackId)
    if (!node) {
      node = new SynthTrackNode(this.ctx, this.mixer.trackInput(trackId))
      this.synths.set(trackId, node)
    }
    return node
  }

  removeSynth(trackId: string): void {
    this.synths.get(trackId)?.dispose()
    this.synths.delete(trackId)
  }

  /** Remove the buses of tracks that no longer exist. */
  retainSynths(trackIds: Iterable<string>): void {
    const keep = new Set(trackIds)
    for (const id of [...this.synths.keys()]) if (!keep.has(id)) this.removeSynth(id)
  }

  playSynthNote(trackId: string, params: SynthParams, pitch: number, time: number, duration: number, velocity: number): void {
    this.synth(trackId).playNote(params, pitch, time, duration, velocity)
  }

  /** Audition a note right now (piano roll clicks). */
  previewSynthNote(trackId: string, params: SynthParams, pitch: number, velocity = 0.8, duration = 0.25): void {
    void this.resume().then(() => this.synth(trackId).playNote(params, pitch, this.ctx.currentTime, duration, velocity, true))
  }

  stopAllSynths(): void {
    for (const node of this.synths.values()) node.stopAll()
  }
}
