/**
 * Mixer data: insert effects, sends, sidechain ducking, return buses.
 * Plain data with limits, defaults and a sanitizer for song.json. No Web Audio here.
 */

export const EFFECT_TYPES = ['eq', 'filter', 'compressor', 'distortion'] as const
export type EffectType = (typeof EFFECT_TYPES)[number]

export const EFFECT_LABELS: Record<EffectType, string> = {
  eq: 'EQ',
  filter: 'Filter',
  compressor: 'Compressor',
  distortion: 'Distortion',
}

interface FxBase {
  id: string
  /** false = bypassed */
  on: boolean
}

/** 3-band EQ: low shelf at 120 Hz, peaking mid, high shelf at 8 kHz. Gains in dB. */
export interface EqFx extends FxBase {
  type: 'eq'
  low: number
  mid: number
  midFreq: number
  high: number
}

export interface FilterFx extends FxBase {
  type: 'filter'
  mode: 'lowpass' | 'highpass'
  cutoff: number
  resonance: number
}

export interface CompressorFx extends FxBase {
  type: 'compressor'
  /** dB */
  threshold: number
  ratio: number
  /** seconds */
  attack: number
  release: number
  /** Make-up gain, dB. */
  makeup: number
}

export interface DistortionFx extends FxBase {
  type: 'distortion'
  /** 0 .. 1 */
  drive: number
  /** Low-pass after the shaper, Hz. */
  tone: number
  /** Dry/wet, 0 .. 1. */
  mix: number
}

export type Effect = EqFx | FilterFx | CompressorFx | DistortionFx

/** Post-fader send levels to the two return buses, 0 .. 1. */
export interface Sends {
  reverb: number
  delay: number
}

/**
 * Sidechain ducking: every hit of the trigger pad pulls this channel's level
 * down by `amount` and lets it come back over `release` seconds (house "pump").
 */
export interface Sidechain {
  amount: number
  release: number
}

export interface ReverbParams {
  /** Return level, dB. */
  volume: number
  /** Reverb tail (time to fall 60 dB), seconds. */
  decay: number
  /** seconds */
  predelay: number
  /** Low-pass on the tail, Hz. */
  damping: number
}

export interface DelayParams {
  volume: number
  /** Delay time in steps (1 = 1/16, 3 = dotted 1/8, 4 = 1/4); follows the tempo. */
  time: number
  /** 0 .. 0.9 */
  feedback: number
  damping: number
  pingPong: boolean
}

type Range = { min: number; max: number }
const r = (min: number, max: number): Range => ({ min, max })

export const MIX_LIMITS = {
  eqGain: r(-15, 15),
  midFreq: r(100, 8000),
  cutoff: r(20, 20000),
  resonance: r(0.1, 20),
  threshold: r(-60, 0),
  ratio: r(1, 20),
  attack: r(0.001, 0.3),
  release: r(0.01, 1),
  makeup: r(0, 24),
  drive: r(0, 1),
  tone: r(500, 16000),
  mix: r(0, 1),
  send: r(0, 1),
  duckAmount: r(0, 1),
  duckRelease: r(0.03, 1),
  reverbDecay: r(0.2, 10),
  predelay: r(0, 0.2),
  damping: r(800, 20000),
  delayTime: r(1, 16),
  feedback: r(0, 0.9),
  /** Allowed delay times in steps for the UI. */
  delaySteps: [1, 2, 3, 4, 6, 8],
} as const

export function makeEffect(type: EffectType, id: string): Effect {
  switch (type) {
    case 'eq':
      return { id, type, on: true, low: 0, mid: 0, midFreq: 1000, high: 0 }
    case 'filter':
      return { id, type, on: true, mode: 'lowpass', cutoff: 8000, resonance: 0.7 }
    case 'compressor':
      return { id, type, on: true, threshold: -18, ratio: 4, attack: 0.01, release: 0.15, makeup: 4 }
    case 'distortion':
      return { id, type, on: true, drive: 0.3, tone: 6000, mix: 0.5 }
  }
}

export const NO_SENDS: Sends = { reverb: 0, delay: 0 }
export const NO_SIDECHAIN: Sidechain = { amount: 0, release: 0.2 }
export const DEFAULT_REVERB: ReverbParams = { volume: -6, decay: 2.2, predelay: 0.02, damping: 7000 }
export const DEFAULT_DELAY: DelayParams = { volume: -8, time: 3, feedback: 0.35, damping: 8000, pingPong: true }

// ---------- sanitizing untrusted JSON ----------

const clamp = (v: number, { min, max }: Range) => Math.min(max, Math.max(min, v))
function num(v: unknown, fallback: number, range: Range): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, range) : fallback
}
function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
}

export function sanitizeEffect(v: unknown, fallbackId: string): Effect | null {
  const o = obj(v)
  if (!(EFFECT_TYPES as readonly unknown[]).includes(o.type)) return null
  const id = typeof o.id === 'string' && o.id ? o.id : fallbackId
  const d = makeEffect(o.type as EffectType, id)
  const on = typeof o.on === 'boolean' ? o.on : true
  const L = MIX_LIMITS
  switch (d.type) {
    case 'eq':
      return {
        ...d,
        on,
        low: num(o.low, d.low, L.eqGain),
        mid: num(o.mid, d.mid, L.eqGain),
        midFreq: num(o.midFreq, d.midFreq, L.midFreq),
        high: num(o.high, d.high, L.eqGain),
      }
    case 'filter':
      return {
        ...d,
        on,
        mode: o.mode === 'highpass' ? 'highpass' : 'lowpass',
        cutoff: num(o.cutoff, d.cutoff, L.cutoff),
        resonance: num(o.resonance, d.resonance, L.resonance),
      }
    case 'compressor':
      return {
        ...d,
        on,
        threshold: num(o.threshold, d.threshold, L.threshold),
        ratio: num(o.ratio, d.ratio, L.ratio),
        attack: num(o.attack, d.attack, L.attack),
        release: num(o.release, d.release, L.release),
        makeup: num(o.makeup, d.makeup, L.makeup),
      }
    case 'distortion':
      return {
        ...d,
        on,
        drive: num(o.drive, d.drive, L.drive),
        tone: num(o.tone, d.tone, L.tone),
        mix: num(o.mix, d.mix, L.mix),
      }
  }
}

/** Effects list: unknown types are dropped, duplicate ids renamed. */
export function sanitizeEffects(v: unknown): Effect[] {
  if (!Array.isArray(v)) return []
  const out: Effect[] = []
  const ids = new Set<string>()
  v.slice(0, 8).forEach((raw, i) => {
    const fx = sanitizeEffect(raw, `fx${i + 1}`)
    if (!fx) return
    while (ids.has(fx.id)) fx.id = `${fx.id}_`
    ids.add(fx.id)
    out.push(fx)
  })
  return out
}

export function sanitizeSends(v: unknown): Sends {
  const o = obj(v)
  return { reverb: num(o.reverb, 0, MIX_LIMITS.send), delay: num(o.delay, 0, MIX_LIMITS.send) }
}

export function sanitizeSidechain(v: unknown): Sidechain {
  const o = obj(v)
  return {
    amount: num(o.amount, 0, MIX_LIMITS.duckAmount),
    release: num(o.release, NO_SIDECHAIN.release, MIX_LIMITS.duckRelease),
  }
}

export function sanitizeReverb(v: unknown, volumeRange: Range): ReverbParams {
  const o = obj(v)
  const d = DEFAULT_REVERB
  return {
    volume: num(o.volume, d.volume, volumeRange),
    decay: num(o.decay, d.decay, MIX_LIMITS.reverbDecay),
    predelay: num(o.predelay, d.predelay, MIX_LIMITS.predelay),
    damping: num(o.damping, d.damping, MIX_LIMITS.damping),
  }
}

export function sanitizeDelay(v: unknown, volumeRange: Range): DelayParams {
  const o = obj(v)
  const d = DEFAULT_DELAY
  return {
    volume: num(o.volume, d.volume, volumeRange),
    time: Math.round(num(o.time, d.time, MIX_LIMITS.delayTime)),
    feedback: num(o.feedback, d.feedback, MIX_LIMITS.feedback),
    damping: num(o.damping, d.damping, MIX_LIMITS.damping),
    pingPong: typeof o.pingPong === 'boolean' ? o.pingPong : d.pingPong,
  }
}

/** Swing as in MPC-style drum machines: 50 = straight, 66 ≈ triplet feel, 75 = maximum. */
export const SWING_LIMITS = { min: 50, max: 75 } as const

/** Delay of every second step, as a fraction of a step. */
export const swingOffset = (swingPercent: number) => Math.max(0, (swingPercent / 100) * 2 - 1)
