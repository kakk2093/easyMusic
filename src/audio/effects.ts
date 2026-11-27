import type { CompressorFx, DistortionFx, Effect, EqFx, FilterFx } from './mixTypes'

/** One insert effect built from native nodes. */
interface FxUnit {
  readonly input: AudioNode
  readonly output: AudioNode
  update(fx: Effect): void
  dispose(): void
}

const smooth = (param: AudioParam, value: number, ctx: BaseAudioContext) =>
  param.setTargetAtTime(value, ctx.currentTime, 0.015)

const dbToGain = (db: number) => 10 ** (db / 20)

class EqUnit implements FxUnit {
  private readonly ctx: BaseAudioContext
  private readonly low: BiquadFilterNode
  private readonly mid: BiquadFilterNode
  private readonly high: BiquadFilterNode
  readonly input: AudioNode
  readonly output: AudioNode

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.low = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 120 })
    this.mid = new BiquadFilterNode(ctx, { type: 'peaking', Q: 0.9 })
    this.high = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 8000 })
    this.low.connect(this.mid).connect(this.high)
    this.input = this.low
    this.output = this.high
  }

  update(fx: Effect): void {
    const p = fx as EqFx
    smooth(this.low.gain, p.low, this.ctx)
    smooth(this.mid.gain, p.mid, this.ctx)
    smooth(this.mid.frequency, p.midFreq, this.ctx)
    smooth(this.high.gain, p.high, this.ctx)
  }

  dispose(): void {
    this.low.disconnect()
    this.mid.disconnect()
    this.high.disconnect()
  }
}

class FilterUnit implements FxUnit {
  private readonly ctx: BaseAudioContext
  private readonly filter: BiquadFilterNode
  readonly input: AudioNode
  readonly output: AudioNode

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.filter = new BiquadFilterNode(ctx)
    this.input = this.output = this.filter
  }

  update(fx: Effect): void {
    const p = fx as FilterFx
    this.filter.type = p.mode
    smooth(this.filter.frequency, p.cutoff, this.ctx)
    smooth(this.filter.Q, p.resonance, this.ctx)
  }

  dispose(): void {
    this.filter.disconnect()
  }
}

class CompressorUnit implements FxUnit {
  private readonly ctx: BaseAudioContext
  private readonly comp: DynamicsCompressorNode
  private readonly makeup: GainNode
  readonly input: AudioNode
  readonly output: AudioNode

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.comp = new DynamicsCompressorNode(ctx, { knee: 6 })
    this.makeup = new GainNode(ctx)
    this.comp.connect(this.makeup)
    this.input = this.comp
    this.output = this.makeup
  }

  update(fx: Effect): void {
    const p = fx as CompressorFx
    smooth(this.comp.threshold, p.threshold, this.ctx)
    smooth(this.comp.ratio, p.ratio, this.ctx)
    smooth(this.comp.attack, p.attack, this.ctx)
    smooth(this.comp.release, p.release, this.ctx)
    smooth(this.makeup.gain, dbToGain(p.makeup), this.ctx)
  }

  dispose(): void {
    this.comp.disconnect()
    this.makeup.disconnect()
  }
}

/** Soft-clip curve normalized so that full scale stays full scale. */
export function distortionCurve(drive: number, size = 2048): Float32Array<ArrayBuffer> {
  const k = 1 + drive * 40
  const norm = Math.tanh(k)
  const curve = new Float32Array(size)
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1
    curve[i] = Math.tanh(k * x) / norm
  }
  return curve
}

class DistortionUnit implements FxUnit {
  private readonly ctx: BaseAudioContext
  private readonly split: GainNode
  private readonly shaper: WaveShaperNode
  private readonly tone: BiquadFilterNode
  private readonly wet: GainNode
  private readonly dry: GainNode
  private readonly sum: GainNode
  private drive = -1
  readonly input: AudioNode
  readonly output: AudioNode

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.split = new GainNode(ctx)
    this.shaper = new WaveShaperNode(ctx, { oversample: '4x' })
    this.tone = new BiquadFilterNode(ctx, { type: 'lowpass' })
    this.wet = new GainNode(ctx)
    this.dry = new GainNode(ctx)
    this.sum = new GainNode(ctx)
    this.split.connect(this.shaper).connect(this.tone).connect(this.wet).connect(this.sum)
    this.split.connect(this.dry).connect(this.sum)
    this.input = this.split
    this.output = this.sum
  }

  update(fx: Effect): void {
    const p = fx as DistortionFx
    if (p.drive !== this.drive) {
      this.drive = p.drive
      this.shaper.curve = distortionCurve(p.drive)
    }
    smooth(this.tone.frequency, p.tone, this.ctx)
    // Equal-power crossfade; the wet side is a little quieter because clipping is louder.
    smooth(this.wet.gain, Math.sin((p.mix * Math.PI) / 2) * 0.7, this.ctx)
    smooth(this.dry.gain, Math.cos((p.mix * Math.PI) / 2), this.ctx)
  }

  dispose(): void {
    for (const n of [this.split, this.shaper, this.tone, this.wet, this.dry, this.sum]) n.disconnect()
  }
}

function createUnit(ctx: BaseAudioContext, fx: Effect): FxUnit {
  switch (fx.type) {
    case 'eq':
      return new EqUnit(ctx)
    case 'filter':
      return new FilterUnit(ctx)
    case 'compressor':
      return new CompressorUnit(ctx)
    case 'distortion':
      return new DistortionUnit(ctx)
  }
}

/**
 * Ordered chain of insert effects between `input` and `output`.
 * Parameter changes update nodes in place; adding, removing, reordering or
 * bypassing effects rewires the chain (units are reused by id).
 */
export class FxChain {
  private readonly ctx: BaseAudioContext
  private readonly input: AudioNode
  private readonly output: AudioNode
  private units = new Map<string, { type: string; unit: FxUnit }>()
  private structure = ''

  constructor(ctx: BaseAudioContext, input: AudioNode, output: AudioNode) {
    this.ctx = ctx
    this.input = input
    this.output = output
    input.connect(output)
  }

  set(effects: Effect[]): void {
    const active = effects.filter((f) => f.on)
    const structure = active.map((f) => `${f.id}:${f.type}`).join('|')
    if (structure !== this.structure) {
      this.structure = structure
      this.input.disconnect()
      const next = new Map<string, { type: string; unit: FxUnit }>()
      for (const fx of active) {
        const old = this.units.get(fx.id)
        const entry = old && old.type === fx.type ? old : { type: fx.type, unit: createUnit(this.ctx, fx) }
        entry.unit.output.disconnect()
        next.set(fx.id, entry)
      }
      for (const [id, entry] of this.units) if (next.get(id) !== entry) entry.unit.dispose()
      this.units = next
      let node: AudioNode = this.input
      for (const fx of active) {
        const unit = next.get(fx.id)!.unit
        node.connect(unit.input)
        node = unit.output
      }
      node.connect(this.output)
    }
    for (const fx of active) this.units.get(fx.id)?.unit.update(fx)
  }

  dispose(): void {
    for (const { unit } of this.units.values()) unit.dispose()
    this.units.clear()
    this.input.disconnect()
  }
}
