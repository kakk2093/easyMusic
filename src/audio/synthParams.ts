/**
 * Parameters of the subtractive synth, their limits, built-in presets and a
 * sanitizer used when reading song.json. Plain data, no Web Audio here.
 */

export const WAVES = ['sawtooth', 'square', 'triangle', 'sine'] as const
export type Wave = (typeof WAVES)[number]

export const FILTER_TYPES = ['lowpass', 'highpass', 'bandpass'] as const
export type FilterType = (typeof FILTER_TYPES)[number]

export interface OscParams {
  wave: Wave
  /** Octave shift, -3 .. 3. */
  octave: number
  /** Semitone shift, -12 .. 12. */
  semi: number
  /** Fine tune in cents, -100 .. 100. */
  detune: number
  /** 0 .. 1 (0 = oscillator off). */
  level: number
}

/** Envelope: attack, decay, release in seconds; sustain level 0 .. 1. */
export interface Adsr {
  a: number
  d: number
  s: number
  r: number
}

export interface FilterParams {
  type: FilterType
  /** Hz, 20 .. 20000. */
  cutoff: number
  /** Q, 0.1 .. 30. */
  resonance: number
  /** How far the filter envelope opens the cutoff, in octaves, -4 .. 8. */
  envAmount: number
  /** 0 = same cutoff for all notes, 1 = cutoff follows the pitch fully. */
  keyTrack: number
}

export interface SynthParams {
  osc1: OscParams
  osc2: OscParams
  /** Sine one octave below osc1, 0 .. 1. */
  sub: number
  filter: FilterParams
  ampEnv: Adsr
  filterEnv: Adsr
  /** Pitch drop at note start (808 / kicks / zaps): semitones and decay time. */
  pitchEnv: { amount: number; decay: number }
  /** One note at a time; notes that touch glide into each other. */
  mono: boolean
  /** Glide time, seconds (mono only). */
  glide: number
}

type Range = { min: number; max: number }
const r = (min: number, max: number): Range => ({ min, max })

export const SYNTH_LIMITS = {
  octave: r(-3, 3),
  semi: r(-12, 12),
  detune: r(-100, 100),
  level: r(0, 1),
  cutoff: r(20, 20000),
  resonance: r(0.1, 30),
  envAmount: r(-4, 8),
  keyTrack: r(0, 1),
  attack: r(0.001, 4),
  decay: r(0.005, 4),
  sustain: r(0, 1),
  release: r(0.005, 6),
  pitchAmount: r(-24, 48),
  pitchDecay: r(0.005, 2),
  glide: r(0, 1),
} as const

export const INIT_SYNTH: SynthParams = {
  osc1: { wave: 'sawtooth', octave: 0, semi: 0, detune: 0, level: 1 },
  osc2: { wave: 'sawtooth', octave: 0, semi: 0, detune: 7, level: 0.5 },
  sub: 0,
  filter: { type: 'lowpass', cutoff: 2400, resonance: 1, envAmount: 2, keyTrack: 0.5 },
  ampEnv: { a: 0.005, d: 0.3, s: 0.7, r: 0.15 },
  filterEnv: { a: 0.005, d: 0.25, s: 0.3, r: 0.2 },
  pitchEnv: { amount: 0, decay: 0.05 },
  mono: false,
  glide: 0.05,
}

type Patch = {
  [K in keyof SynthParams]?: SynthParams[K] extends object ? Partial<SynthParams[K]> : SynthParams[K]
}

function preset(patch: Patch): SynthParams {
  const p = structuredClone(INIT_SYNTH)
  for (const key of Object.keys(patch) as (keyof SynthParams)[]) {
    const v = patch[key]
    if (v !== null && typeof v === 'object') Object.assign(p[key] as object, v)
    else (p as unknown as Record<string, unknown>)[key] = v
  }
  return p
}

/** Built-in presets, a starting point for house / techno / DnB / trap sounds. */
export const SYNTH_PRESETS: Record<string, SynthParams> = {
  Init: preset({}),
  'House Bass': preset({
    osc1: { wave: 'sawtooth' },
    osc2: { wave: 'square', octave: -1, detune: 0, level: 0.6 },
    filter: { cutoff: 380, resonance: 4, envAmount: 2.5, keyTrack: 0.3 },
    filterEnv: { a: 0.002, d: 0.18, s: 0.1, r: 0.1 },
    ampEnv: { a: 0.003, d: 0.25, s: 0.5, r: 0.06 },
    mono: true,
    glide: 0.03,
  }),
  'Sub Bass': preset({
    osc1: { wave: 'sine' },
    osc2: { wave: 'triangle', level: 0.25, detune: 0 },
    filter: { cutoff: 300, resonance: 0.7, envAmount: 0, keyTrack: 0 },
    ampEnv: { a: 0.005, d: 0.3, s: 0.9, r: 0.08 },
    mono: true,
    glide: 0.04,
  }),
  Acid: preset({
    osc1: { wave: 'sawtooth' },
    osc2: { level: 0 },
    filter: { cutoff: 320, resonance: 16, envAmount: 4, keyTrack: 0.4 },
    filterEnv: { a: 0.002, d: 0.22, s: 0, r: 0.1 },
    ampEnv: { a: 0.002, d: 0.3, s: 0.6, r: 0.05 },
    mono: true,
    glide: 0.06,
  }),
  Reese: preset({
    osc1: { wave: 'sawtooth', detune: -14 },
    osc2: { wave: 'sawtooth', detune: 14, level: 1 },
    sub: 0.5,
    filter: { cutoff: 900, resonance: 2, envAmount: 0.5, keyTrack: 0.2 },
    ampEnv: { a: 0.01, d: 0.5, s: 0.9, r: 0.15 },
    mono: true,
    glide: 0.08,
  }),
  '808': preset({
    osc1: { wave: 'sine' },
    osc2: { wave: 'triangle', level: 0.15, detune: 0 },
    filter: { cutoff: 800, resonance: 0.7, envAmount: 0, keyTrack: 0 },
    ampEnv: { a: 0.002, d: 1.2, s: 0.3, r: 0.4 },
    pitchEnv: { amount: 12, decay: 0.05 },
    mono: true,
    glide: 0.1,
  }),
  Pluck: preset({
    osc1: { wave: 'sawtooth' },
    osc2: { wave: 'square', octave: 1, level: 0.3 },
    filter: { cutoff: 500, resonance: 3, envAmount: 4, keyTrack: 0.6 },
    filterEnv: { a: 0.001, d: 0.16, s: 0, r: 0.15 },
    ampEnv: { a: 0.002, d: 0.35, s: 0, r: 0.2 },
  }),
  'Chord Stab': preset({
    osc1: { wave: 'sawtooth', detune: -8 },
    osc2: { wave: 'sawtooth', detune: 8, level: 0.9 },
    filter: { cutoff: 1100, resonance: 2, envAmount: 2, keyTrack: 0.5 },
    filterEnv: { a: 0.002, d: 0.2, s: 0.1, r: 0.15 },
    ampEnv: { a: 0.003, d: 0.28, s: 0, r: 0.15 },
  }),
  Pad: preset({
    osc1: { wave: 'sawtooth', detune: -10 },
    osc2: { wave: 'sawtooth', detune: 10, level: 1 },
    filter: { cutoff: 1600, resonance: 1, envAmount: 1, keyTrack: 0.3 },
    filterEnv: { a: 0.8, d: 1.5, s: 0.5, r: 1.2 },
    ampEnv: { a: 0.5, d: 1, s: 0.8, r: 1.5 },
  }),
  Lead: preset({
    osc1: { wave: 'square' },
    osc2: { wave: 'sawtooth', octave: 1, detune: 5, level: 0.4 },
    filter: { cutoff: 2800, resonance: 3, envAmount: 1.5, keyTrack: 0.6 },
    ampEnv: { a: 0.005, d: 0.2, s: 0.8, r: 0.2 },
    mono: true,
    glide: 0.05,
  }),
}

export const PRESET_NAMES = Object.keys(SYNTH_PRESETS)

export function presetCopy(name: string): SynthParams {
  return structuredClone(SYNTH_PRESETS[name] ?? INIT_SYNTH)
}

const clamp = (v: number, { min, max }: Range) => Math.min(max, Math.max(min, v))

function num(v: unknown, fallback: number, range: Range): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, range) : fallback
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
}

function osc(v: unknown, d: OscParams): OscParams {
  const o = obj(v)
  return {
    wave: (WAVES as readonly unknown[]).includes(o.wave) ? (o.wave as Wave) : d.wave,
    octave: Math.round(num(o.octave, d.octave, SYNTH_LIMITS.octave)),
    semi: Math.round(num(o.semi, d.semi, SYNTH_LIMITS.semi)),
    detune: num(o.detune, d.detune, SYNTH_LIMITS.detune),
    level: num(o.level, d.level, SYNTH_LIMITS.level),
  }
}

function adsr(v: unknown, d: Adsr): Adsr {
  const o = obj(v)
  return {
    a: num(o.a, d.a, SYNTH_LIMITS.attack),
    d: num(o.d, d.d, SYNTH_LIMITS.decay),
    s: num(o.s, d.s, SYNTH_LIMITS.sustain),
    r: num(o.r, d.r, SYNTH_LIMITS.release),
  }
}

/** Build valid synth params from untrusted JSON; missing or bad values fall back to Init. */
export function sanitizeSynthParams(v: unknown): SynthParams {
  const o = obj(v)
  const d = INIT_SYNTH
  const f = obj(o.filter)
  const pe = obj(o.pitchEnv)
  return {
    osc1: osc(o.osc1, d.osc1),
    osc2: osc(o.osc2, d.osc2),
    sub: num(o.sub, d.sub, SYNTH_LIMITS.level),
    filter: {
      type: (FILTER_TYPES as readonly unknown[]).includes(f.type) ? (f.type as FilterType) : d.filter.type,
      cutoff: num(f.cutoff, d.filter.cutoff, SYNTH_LIMITS.cutoff),
      resonance: num(f.resonance, d.filter.resonance, SYNTH_LIMITS.resonance),
      envAmount: num(f.envAmount, d.filter.envAmount, SYNTH_LIMITS.envAmount),
      keyTrack: num(f.keyTrack, d.filter.keyTrack, SYNTH_LIMITS.keyTrack),
    },
    ampEnv: adsr(o.ampEnv, d.ampEnv),
    filterEnv: adsr(o.filterEnv, d.filterEnv),
    pitchEnv: {
      amount: num(pe.amount, d.pitchEnv.amount, SYNTH_LIMITS.pitchAmount),
      decay: num(pe.decay, d.pitchEnv.decay, SYNTH_LIMITS.pitchDecay),
    },
    mono: typeof o.mono === 'boolean' ? o.mono : d.mono,
    glide: num(o.glide, d.glide, SYNTH_LIMITS.glide),
  }
}
