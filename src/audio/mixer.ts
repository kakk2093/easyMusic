import { FxChain } from './effects'
import type { DelayParams, Effect, ReverbParams, Sends, Sidechain } from './mixTypes'

export const dbToGain = (db: number) => (db <= -60 ? 0 : 10 ** (db / 20))

const smooth = (param: AudioParam, value: number, ctx: BaseAudioContext) =>
  param.setTargetAtTime(value, ctx.currentTime, 0.015)

/** Peak level of an analyser in dBFS (-Infinity for silence). */
function peakDb(analyser: AnalyserNode, buf: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(buf)
  let peak = 0
  for (const v of buf) peak = Math.max(peak, Math.abs(v))
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity
}

/** Settings of one mixer channel. */
export interface StripParams {
  volume: number
  pan: number
  /** false when muted or silenced by someone else's solo */
  audible: boolean
  fx: Effect[]
  sends: Sends
  sidechain: Sidechain
}

/**
 * Mixer channel:
 * input -> inserts -> duck (sidechain) -> fader -> pan -> meter -> destination
 *                                           \-> reverb send, delay send (post-fader)
 */
export class ChannelStrip {
  private readonly ctx: BaseAudioContext
  readonly input: GainNode
  private readonly fxOut: GainNode
  private readonly duck: GainNode
  private readonly fader: GainNode
  private readonly panner: StereoPannerNode
  private readonly analyser: AnalyserNode
  private readonly reverbSend: GainNode
  private readonly delaySend: GainNode
  private readonly chain: FxChain
  private readonly meterBuf: Float32Array<ArrayBuffer>
  sidechain: Sidechain = { amount: 0, release: 0.2 }

  constructor(ctx: BaseAudioContext, destination: AudioNode, reverbIn: AudioNode | null, delayIn: AudioNode | null) {
    this.ctx = ctx
    this.input = new GainNode(ctx)
    this.fxOut = new GainNode(ctx)
    this.duck = new GainNode(ctx)
    this.fader = new GainNode(ctx)
    this.panner = new StereoPannerNode(ctx)
    this.analyser = new AnalyserNode(ctx, { fftSize: 512 })
    this.reverbSend = new GainNode(ctx, { gain: 0 })
    this.delaySend = new GainNode(ctx, { gain: 0 })
    this.meterBuf = new Float32Array(this.analyser.fftSize)
    this.chain = new FxChain(ctx, this.input, this.fxOut)
    this.fxOut.connect(this.duck).connect(this.fader).connect(this.panner)
    this.panner.connect(this.analyser)
    this.panner.connect(destination)
    if (reverbIn) this.panner.connect(this.reverbSend).connect(reverbIn)
    if (delayIn) this.panner.connect(this.delaySend).connect(delayIn)
  }

  set(p: StripParams): void {
    smooth(this.fader.gain, p.audible ? dbToGain(p.volume) : 0, this.ctx)
    smooth(this.panner.pan, p.pan, this.ctx)
    smooth(this.reverbSend.gain, p.sends.reverb, this.ctx)
    smooth(this.delaySend.gain, p.sends.delay, this.ctx)
    this.chain.set(p.fx)
    this.sidechain = p.sidechain
  }

  /** Schedule one duck: fast dip at `time`, then recovery over the release. */
  duckAt(time: number): void {
    const { amount, release } = this.sidechain
    if (amount <= 0) return
    const g = this.duck.gain
    g.setTargetAtTime(1 - amount, time, 0.002)
    g.setTargetAtTime(1, time + 0.012, release / 4)
  }

  /** Cancel scheduled ducks (on Stop) and return to full level. */
  resetDuck(): void {
    const now = this.ctx.currentTime
    this.duck.gain.cancelScheduledValues(now)
    this.duck.gain.setTargetAtTime(1, now, 0.02)
  }

  /** Current peak level, dBFS. */
  meter(): number {
    return peakDb(this.analyser, this.meterBuf)
  }

  dispose(): void {
    this.chain.dispose()
    for (const n of [this.fxOut, this.duck, this.fader, this.panner, this.analyser, this.reverbSend, this.delaySend]) {
      n.disconnect()
    }
  }
}

/** Stereo reverb from a generated impulse response (noise with an exponential tail). */
export function makeImpulse(ctx: BaseAudioContext, decay: number): AudioBuffer {
  const sr = ctx.sampleRate
  const length = Math.max(1, Math.floor(sr * decay))
  const buf = ctx.createBuffer(2, length, sr)
  let seed = 12345
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return (seed / 4294967296) * 2 - 1
  }
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch)
    let energy = 0
    for (let i = 0; i < length; i++) {
      // -60 dB at `decay` seconds.
      data[i] = rand() * Math.exp((-6.9 * i) / length)
      energy += data[i] * data[i]
    }
    // Unit energy: the wet signal comes out at about the level that went in,
    // whatever the decay (the built-in normalization is ~10 dB quieter).
    const k = 1 / Math.sqrt(energy)
    for (let i = 0; i < length; i++) data[i] *= k
  }
  return buf
}

/** Reverb return bus: input -> predelay -> convolver -> damping -> fader -> meter -> master. */
export class ReverbReturn {
  private readonly ctx: BaseAudioContext
  readonly input: GainNode
  private readonly predelay: DelayNode
  private readonly convolver: ConvolverNode
  private readonly damping: BiquadFilterNode
  private readonly fader: GainNode
  private readonly analyser: AnalyserNode
  private readonly meterBuf: Float32Array<ArrayBuffer>
  private decay = -1
  private impulseTimer: ReturnType<typeof setTimeout> | null = null

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx
    this.input = new GainNode(ctx)
    this.predelay = new DelayNode(ctx, { maxDelayTime: 0.5 })
    this.convolver = new ConvolverNode(ctx, { disableNormalization: true })
    this.damping = new BiquadFilterNode(ctx, { type: 'lowpass' })
    this.fader = new GainNode(ctx)
    this.analyser = new AnalyserNode(ctx, { fftSize: 512 })
    this.meterBuf = new Float32Array(this.analyser.fftSize)
    this.input.connect(this.predelay).connect(this.convolver).connect(this.damping).connect(this.fader)
    this.fader.connect(this.analyser)
    this.fader.connect(destination)
  }

  set(p: ReverbParams, audible: boolean): void {
    smooth(this.fader.gain, audible ? dbToGain(p.volume) : 0, this.ctx)
    smooth(this.predelay.delayTime, p.predelay, this.ctx)
    smooth(this.damping.frequency, p.damping, this.ctx)
    if (p.decay !== this.decay) {
      const first = this.decay < 0
      this.decay = p.decay
      // Building an impulse is heavy: do it at once the first time, debounced while a knob moves.
      if (this.impulseTimer) clearTimeout(this.impulseTimer)
      const build = () => {
        this.convolver.buffer = makeImpulse(this.ctx, this.decay)
      }
      if (first) build()
      else this.impulseTimer = setTimeout(build, 120)
    }
  }

  meter(): number {
    return peakDb(this.analyser, this.meterBuf)
  }
}

/**
 * Tempo-synced stereo delay return. Two delay lines; with ping-pong the
 * feedback crosses between left and right, otherwise each line feeds itself.
 */
export class DelayReturn {
  private readonly ctx: BaseAudioContext
  readonly input: GainNode
  private readonly left: DelayNode
  private readonly right: DelayNode
  private readonly dampL: BiquadFilterNode
  private readonly dampR: BiquadFilterNode
  private readonly selfL: GainNode
  private readonly selfR: GainNode
  private readonly crossLR: GainNode
  private readonly crossRL: GainNode
  private readonly toRight: GainNode
  private readonly fader: GainNode
  private readonly analyser: AnalyserNode
  private readonly meterBuf: Float32Array<ArrayBuffer>

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx
    this.input = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit' })
    this.left = new DelayNode(ctx, { maxDelayTime: 4 })
    this.right = new DelayNode(ctx, { maxDelayTime: 4 })
    this.dampL = new BiquadFilterNode(ctx, { type: 'lowpass' })
    this.dampR = new BiquadFilterNode(ctx, { type: 'lowpass' })
    this.selfL = new GainNode(ctx)
    this.selfR = new GainNode(ctx)
    this.crossLR = new GainNode(ctx)
    this.crossRL = new GainNode(ctx)
    this.toRight = new GainNode(ctx)
    const merger = new ChannelMergerNode(ctx, { numberOfInputs: 2 })
    this.fader = new GainNode(ctx)
    this.analyser = new AnalyserNode(ctx, { fftSize: 512 })
    this.meterBuf = new Float32Array(this.analyser.fftSize)

    this.input.connect(this.left)
    this.left.connect(this.dampL)
    this.right.connect(this.dampR)
    // feedback paths
    this.dampL.connect(this.selfL).connect(this.left)
    this.dampR.connect(this.selfR).connect(this.right)
    this.dampL.connect(this.crossLR).connect(this.right)
    this.dampR.connect(this.crossRL).connect(this.left)
    // outputs
    this.dampL.connect(merger, 0, 0)
    this.dampR.connect(merger, 0, 1)
    this.dampL.connect(this.toRight).connect(merger, 0, 1)
    merger.connect(this.fader)
    this.fader.connect(this.analyser)
    this.fader.connect(destination)
  }

  set(p: DelayParams, stepDuration: number, audible: boolean): void {
    const time = Math.min(4, p.time * stepDuration)
    smooth(this.fader.gain, audible ? dbToGain(p.volume) : 0, this.ctx)
    smooth(this.left.delayTime, time, this.ctx)
    smooth(this.right.delayTime, time, this.ctx)
    smooth(this.dampL.frequency, p.damping, this.ctx)
    smooth(this.dampR.frequency, p.damping, this.ctx)
    smooth(this.selfL.gain, p.pingPong ? 0 : p.feedback, this.ctx)
    smooth(this.selfR.gain, 0, this.ctx)
    smooth(this.crossLR.gain, p.pingPong ? p.feedback : 0, this.ctx)
    smooth(this.crossRL.gain, p.pingPong ? p.feedback : 0, this.ctx)
    // Without ping-pong the left line plays in both speakers.
    smooth(this.toRight.gain, p.pingPong ? 0 : 1, this.ctx)
  }

  meter(): number {
    return peakDb(this.analyser, this.meterBuf)
  }
}

export interface MixParams {
  stepDuration: number
  master: { volume: number; fx: Effect[] }
  reverb: ReverbParams & { mute: boolean }
  delay: DelayParams & { mute: boolean }
  drums: StripParams
  /** Synth track channels by track id. */
  tracks: Record<string, StripParams>
  /** Per-pad sends (pads feed the drum bus; their sends bypass it). */
  pads: Record<string, Sends>
}

/** Whole mixer: drum bus, one channel per synth track, two returns, master. */
export class Mixer {
  private readonly ctx: BaseAudioContext
  readonly master: ChannelStrip
  readonly reverb: ReverbReturn
  readonly delay: DelayReturn
  readonly drums: ChannelStrip
  private readonly tracks = new Map<string, ChannelStrip>()
  private readonly pads = new Map<string, { input: GainNode; reverb: GainNode; delay: GainNode }>()

  constructor(ctx: BaseAudioContext, output: AudioNode) {
    this.ctx = ctx
    this.master = new ChannelStrip(ctx, output, null, null)
    this.reverb = new ReverbReturn(ctx, this.master.input)
    this.delay = new DelayReturn(ctx, this.master.input)
    this.drums = new ChannelStrip(ctx, this.master.input, this.reverb.input, this.delay.input)
  }

  /** Input node for a synth track (created on first use). */
  trackInput(id: string): AudioNode {
    return this.track(id).input
  }

  private track(id: string): ChannelStrip {
    let strip = this.tracks.get(id)
    if (!strip) {
      strip = new ChannelStrip(this.ctx, this.master.input, this.reverb.input, this.delay.input)
      this.tracks.set(id, strip)
    }
    return strip
  }

  /** Input node for a drum pad: feeds the drum bus plus the pad's own sends. */
  padInput(id: string): AudioNode {
    let pad = this.pads.get(id)
    if (!pad) {
      const input = new GainNode(this.ctx)
      const reverb = new GainNode(this.ctx, { gain: 0 })
      const delay = new GainNode(this.ctx, { gain: 0 })
      input.connect(this.drums.input)
      input.connect(reverb).connect(this.reverb.input)
      input.connect(delay).connect(this.delay.input)
      pad = { input, reverb, delay }
      this.pads.set(id, pad)
    }
    return pad.input
  }

  set(p: MixParams): void {
    this.master.set({
      volume: p.master.volume,
      pan: 0,
      audible: true,
      fx: p.master.fx,
      sends: { reverb: 0, delay: 0 },
      sidechain: { amount: 0, release: 0.2 },
    })
    this.reverb.set(p.reverb, !p.reverb.mute)
    this.delay.set(p.delay, p.stepDuration, !p.delay.mute)
    this.drums.set(p.drums)
    for (const [id, params] of Object.entries(p.tracks)) this.track(id).set(params)
    for (const [id, strip] of this.tracks) {
      if (!(id in p.tracks)) {
        strip.dispose()
        this.tracks.delete(id)
      }
    }
    for (const [id, sends] of Object.entries(p.pads)) {
      this.padInput(id)
      const pad = this.pads.get(id)!
      smooth(pad.reverb.gain, sends.reverb, this.ctx)
      smooth(pad.delay.gain, sends.delay, this.ctx)
    }
  }

  /** Sidechain trigger hit at `time`: duck every channel that has ducking enabled. */
  duckAt(time: number): void {
    this.drums.duckAt(time)
    for (const strip of this.tracks.values()) strip.duckAt(time)
  }

  resetDucks(): void {
    this.drums.resetDuck()
    for (const strip of this.tracks.values()) strip.resetDuck()
  }

  /** Peak levels (dBFS) of every channel, for meters. */
  meters(): Record<string, number> {
    const out: Record<string, number> = {
      master: this.master.meter(),
      drums: this.drums.meter(),
      reverb: this.reverb.meter(),
      delay: this.delay.meter(),
    }
    for (const [id, strip] of this.tracks) out[id] = strip.meter()
    return out
  }
}
