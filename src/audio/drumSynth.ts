/**
 * Built-in drum sounds, synthesized directly into sample arrays.
 * Deterministic (seeded noise), synchronous and independent of Web Audio,
 * so the app makes sound right away without any sample files.
 */

export const BUILTIN_DRUMS = ['kick', 'snare', 'clap', 'hat', 'openhat', 'tom', 'rim', 'perc'] as const
export type BuiltinDrum = (typeof BUILTIN_DRUMS)[number]

export const BUILTIN_LABELS: Record<BuiltinDrum, string> = {
  kick: 'Kick',
  snare: 'Snare',
  clap: 'Clap',
  hat: 'Closed Hat',
  openhat: 'Open Hat',
  tom: 'Tom',
  rim: 'Rim',
  perc: 'Perc',
}

export function isBuiltinDrum(name: string): name is BuiltinDrum {
  return (BUILTIN_DRUMS as readonly string[]).includes(name)
}

/** Small seeded PRNG (mulberry32) returning white noise in [-1, 1). */
function noiseGen(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1
  }
}

/** RBJ biquad filter, processed sample by sample. */
class Biquad {
  private b0 = 1
  private b1 = 0
  private b2 = 0
  private a1 = 0
  private a2 = 0
  private x1 = 0
  private x2 = 0
  private y1 = 0
  private y2 = 0

  constructor(type: 'lowpass' | 'highpass' | 'bandpass', freq: number, q: number, sampleRate: number) {
    const w0 = (2 * Math.PI * freq) / sampleRate
    const cos = Math.cos(w0)
    const alpha = Math.sin(w0) / (2 * q)
    let b0: number, b1: number, b2: number
    if (type === 'lowpass') {
      b0 = (1 - cos) / 2
      b1 = 1 - cos
      b2 = (1 - cos) / 2
    } else if (type === 'highpass') {
      b0 = (1 + cos) / 2
      b1 = -(1 + cos)
      b2 = (1 + cos) / 2
    } else {
      b0 = alpha
      b1 = 0
      b2 = -alpha
    }
    const a0 = 1 + alpha
    this.b0 = b0 / a0
    this.b1 = b1 / a0
    this.b2 = b2 / a0
    this.a1 = (-2 * cos) / a0
    this.a2 = (1 - alpha) / a0
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2
    this.x2 = this.x1
    this.x1 = x
    this.y2 = this.y1
    this.y1 = y
    return y
  }
}

const expDecay = (t: number, tau: number) => Math.exp(-t / tau)

function normalize(data: Float32Array, peak = 0.9): Float32Array {
  let max = 0
  for (const v of data) max = Math.max(max, Math.abs(v))
  if (max > 0) {
    const k = peak / max
    for (let i = 0; i < data.length; i++) data[i] *= k
  }
  // Short fade-out so the tail never ends with a click.
  const fade = Math.min(data.length, 64)
  for (let i = 0; i < fade; i++) data[data.length - 1 - i] *= i / fade
  return data
}

function render(seconds: number, sr: number, fn: (t: number, i: number) => number): Float32Array {
  const out = new Float32Array(Math.ceil(seconds * sr))
  for (let i = 0; i < out.length; i++) out[i] = fn(i / sr, i)
  return out
}

function kick(sr: number): Float32Array {
  const noise = noiseGen(1)
  let phase = 0
  return render(0.6, sr, (t) => {
    const freq = 45 + 110 * expDecay(t, 0.035)
    phase += (2 * Math.PI * freq) / sr
    const body = Math.sin(phase) * expDecay(t, 0.22)
    const click = noise() * expDecay(t, 0.002) * 0.4
    return Math.tanh((body + click) * 1.6)
  })
}

function snare(sr: number): Float32Array {
  const noise = noiseGen(2)
  const hp = new Biquad('highpass', 1200, 0.7, sr)
  let p1 = 0
  let p2 = 0
  return render(0.35, sr, (t) => {
    const f = 1 + 0.4 * expDecay(t, 0.01)
    p1 += (2 * Math.PI * 185 * f) / sr
    p2 += (2 * Math.PI * 330 * f) / sr
    const tone = (Math.sin(p1) * 0.7 + Math.sin(p2) * 0.4) * expDecay(t, 0.05)
    const rattle = hp.process(noise()) * expDecay(t, 0.09)
    return tone * 0.8 + rattle
  })
}

function clap(sr: number): Float32Array {
  const noise = noiseGen(3)
  const bp = new Biquad('bandpass', 1100, 1.2, sr)
  const bursts = [0, 0.011, 0.022, 0.031]
  return render(0.4, sr, (t) => {
    let env = 0
    for (let k = 0; k < bursts.length - 1; k++) {
      const dt = t - bursts[k]
      if (dt >= 0) env = Math.max(env, expDecay(dt, 0.004))
    }
    const tail = t - bursts[bursts.length - 1]
    if (tail >= 0) env = Math.max(env, expDecay(tail, 0.09))
    return bp.process(noise()) * env
  })
}

/** 808-style metallic hat: six detuned squares through a highpass. */
function hatSource(sr: number, seconds: number, tau: number, seed: number): Float32Array {
  const ratios = [2, 3, 4.16, 5.43, 6.79, 8.21]
  const base = 40
  const phases = ratios.map(() => 0)
  const hp = new Biquad('highpass', 7000, 0.8, sr)
  const hp2 = new Biquad('highpass', 7000, 0.8, sr)
  const noise = noiseGen(seed)
  return render(seconds, sr, (t) => {
    let s = 0
    for (let k = 0; k < ratios.length; k++) {
      phases[k] = (phases[k] + (base * ratios[k]) / sr) % 1
      s += phases[k] < 0.5 ? 1 : -1
    }
    s = s / ratios.length + noise() * 0.3
    return hp2.process(hp.process(s)) * expDecay(t, tau)
  })
}

function tom(sr: number): Float32Array {
  let phase = 0
  return render(0.5, sr, (t) => {
    const freq = 95 + 60 * expDecay(t, 0.05)
    phase += (2 * Math.PI * freq) / sr
    return Math.sin(phase) * expDecay(t, 0.16)
  })
}

function rim(sr: number): Float32Array {
  const bp = new Biquad('bandpass', 1700, 3, sr)
  let p1 = 0
  let p2 = 0
  return render(0.08, sr, (t) => {
    p1 += (2 * Math.PI * 1700) / sr
    p2 += (2 * Math.PI * 480) / sr
    const s = Math.sin(p1) * 0.8 + Math.sin(p2) * 0.6
    return bp.process(s) * 3 * expDecay(t, 0.012)
  })
}

function perc(sr: number): Float32Array {
  // Cowbell-ish: two squares bandpassed.
  const bp = new Biquad('bandpass', 800, 2.5, sr)
  let p1 = 0
  let p2 = 0
  return render(0.35, sr, (t) => {
    p1 = (p1 + 540 / sr) % 1
    p2 = (p2 + 800 / sr) % 1
    const s = (p1 < 0.5 ? 1 : -1) + (p2 < 0.5 ? 1 : -1)
    const env = t < 0.01 ? 1 : 0.6 * expDecay(t - 0.01, 0.09) + 0.4 * expDecay(t, 0.02)
    return bp.process(s) * env
  })
}

const RENDERERS: Record<BuiltinDrum, (sr: number) => Float32Array> = {
  kick,
  snare,
  clap,
  hat: (sr) => hatSource(sr, 0.12, 0.025, 4),
  openhat: (sr) => hatSource(sr, 0.6, 0.16, 5),
  tom,
  rim,
  perc,
}

/** Render a built-in drum as mono samples at the given sample rate. */
export function renderBuiltinDrum(name: BuiltinDrum, sampleRate: number): Float32Array {
  return normalize(RENDERERS[name](sampleRate))
}
