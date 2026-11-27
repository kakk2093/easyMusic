import { renderBuiltinDrum, type BuiltinDrum } from './drumSynth'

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
}

export const dbToGain = (db: number) => (db <= -60 ? 0 : 10 ** (db / 20))

/**
 * Owns the AudioContext, the master bus and the decoded buffers of every pad.
 * Knows nothing about React or the song structure.
 */
export class AudioEngine {
  readonly ctx: AudioContext
  readonly master: GainNode
  private readonly limiter: DynamicsCompressorNode
  private readonly buffers = new Map<string, AudioBuffer>()
  private readonly builtinCache = new Map<BuiltinDrum, AudioBuffer>()

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' })
    this.master = this.ctx.createGain()
    this.master.gain.value = dbToGain(-3)
    // Gentle safety limiter so stacked hits do not clip hard.
    this.limiter = this.ctx.createDynamicsCompressor()
    this.limiter.threshold.value = -3
    this.limiter.knee.value = 0
    this.limiter.ratio.value = 20
    this.limiter.attack.value = 0.002
    this.limiter.release.value = 0.1
    this.master.connect(this.limiter).connect(this.ctx.destination)
  }

  /** Browsers start the context suspended until a user gesture. */
  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume()
  }

  get now(): number {
    return this.ctx.currentTime
  }

  /** Output latency estimate, seconds (for syncing visuals with what is heard). */
  get outputLatency(): number {
    return (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0)
  }

  setMasterVolume(db: number): void {
    this.master.gain.setTargetAtTime(dbToGain(db), this.ctx.currentTime, 0.01)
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

    const length = buffer.duration / rate
    if (params.decay < length) {
      // Hold briefly, then fade to silence over the decay time.
      amp.gain.setValueAtTime(gainValue, t)
      amp.gain.setValueAtTime(gainValue, t + params.decay * 0.1)
      amp.gain.exponentialRampToValueAtTime(0.0001, t + params.decay)
      src.stop(t + params.decay + 0.01)
    } else {
      amp.gain.value = gainValue
    }

    src.connect(amp).connect(panner).connect(this.master)
    src.onended = () => {
      src.disconnect()
      amp.disconnect()
      panner.disconnect()
    }
    src.start(t)
  }
}
