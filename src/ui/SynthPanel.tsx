import { store } from '../state/app'
import {
  FILTER_TYPES,
  PRESET_NAMES,
  SYNTH_LIMITS,
  WAVES,
  type Adsr,
  type FilterParams,
  type OscParams,
  type SynthParams,
  type Wave,
} from '../audio/synthParams'
import type { SynthTrack } from '../song/types'
import { Knob } from './Knob'

const WAVE_LABELS: Record<Wave, string> = { sawtooth: 'Saw', square: 'Sqr', triangle: 'Tri', sine: 'Sin' }
const FILTER_LABELS = { lowpass: 'LP', highpass: 'HP', bandpass: 'BP' } as const

const fmtTime = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`)
const fmtHz = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz` : `${Math.round(hz)} Hz`)
const fmtPct = (v: number) => `${Math.round(v * 100)}%`
const fmtSigned = (unit: string, digits = 0) => (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}${unit}`

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="syn-section">
      <div className="syn-title">{title}</div>
      <div className="syn-controls">{children}</div>
    </div>
  )
}

function Segmented<T extends string>(props: {
  values: readonly T[]
  labels: Record<T, string>
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="seg vertical">
      {props.values.map((v) => (
        <button key={v} className={`seg-btn${v === props.value ? ' active' : ''}`} onClick={() => props.onChange(v)}>
          {props.labels[v]}
        </button>
      ))}
    </div>
  )
}

/** Sound design panel of a synth track: preset, two oscillators + sub, filter, envelopes, voice mode. */
export function SynthPanel({ track }: { track: SynthTrack }) {
  const p = track.synth
  const set = (patch: Partial<SynthParams>) => store.setSynth(track.id, { ...p, ...patch })
  const setOsc = (key: 'osc1' | 'osc2', patch: Partial<OscParams>) => set({ [key]: { ...p[key], ...patch } })
  const setFilter = (patch: Partial<FilterParams>) => set({ filter: { ...p.filter, ...patch } })
  const setEnv = (key: 'ampEnv' | 'filterEnv', patch: Partial<Adsr>) => set({ [key]: { ...p[key], ...patch } })
  const L = SYNTH_LIMITS

  const osc = (key: 'osc1' | 'osc2', title: string) => {
    const o = p[key]
    return (
      <Section title={title}>
        <Segmented values={WAVES} labels={WAVE_LABELS} value={o.wave} onChange={(wave) => setOsc(key, { wave })} />
        <Knob label="Oct" value={o.octave} {...L.octave} defaultValue={0} step={1} bipolar
          format={fmtSigned('')} onChange={(octave) => setOsc(key, { octave })} />
        <Knob label="Semi" value={o.semi} {...L.semi} defaultValue={0} step={1} bipolar
          format={fmtSigned(' st')} onChange={(semi) => setOsc(key, { semi })} />
        <Knob label="Fine" value={o.detune} {...L.detune} defaultValue={0} step={1} bipolar
          format={fmtSigned(' ct')} onChange={(detune) => setOsc(key, { detune })} />
        <Knob label="Level" value={o.level} {...L.level} defaultValue={key === 'osc1' ? 1 : 0.5}
          format={fmtPct} onChange={(level) => setOsc(key, { level })} />
      </Section>
    )
  }

  const env = (key: 'ampEnv' | 'filterEnv', title: string) => {
    const e = p[key]
    return (
      <Section title={title}>
        <Knob label="A" title="Attack" value={e.a} {...L.attack} log defaultValue={0.005}
          format={fmtTime} onChange={(a) => setEnv(key, { a })} />
        <Knob label="D" title="Decay" value={e.d} {...L.decay} log defaultValue={0.3}
          format={fmtTime} onChange={(d) => setEnv(key, { d })} />
        <Knob label="S" title="Sustain" value={e.s} {...L.sustain} defaultValue={0.7}
          format={fmtPct} onChange={(s) => setEnv(key, { s })} />
        <Knob label="R" title="Release" value={e.r} {...L.release} log defaultValue={0.15}
          format={fmtTime} onChange={(r) => setEnv(key, { r })} />
      </Section>
    )
  }

  return (
    <div className="synth-panel">
      <div className="syn-header">
        <span className="syn-name">{track.name}</span>
        <label className="pr-field" title="Load a built-in preset (replaces the current sound)">
          Preset
          <select value="" onChange={(e) => e.target.value && store.applyPreset(track.id, e.target.value)}>
            <option value="">choose…</option>
            {PRESET_NAMES.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="syn-sections">
        {osc('osc1', 'Osc 1')}
        {osc('osc2', 'Osc 2')}
        <Section title="Sub">
          <Knob label="Level" title="Sub oscillator (sine, one octave below Osc 1)" value={p.sub} {...L.level}
            defaultValue={0} format={fmtPct} onChange={(sub) => set({ sub })} />
        </Section>
        <Section title="Filter">
          <Segmented values={FILTER_TYPES} labels={FILTER_LABELS} value={p.filter.type}
            onChange={(type) => setFilter({ type })} />
          <Knob label="Cutoff" value={p.filter.cutoff} {...L.cutoff} log defaultValue={2400}
            format={fmtHz} onChange={(cutoff) => setFilter({ cutoff })} />
          <Knob label="Reso" title="Resonance" value={p.filter.resonance} {...L.resonance} log defaultValue={1}
            format={(v) => v.toFixed(1)} onChange={(resonance) => setFilter({ resonance })} />
          <Knob label="Env" title="Filter envelope amount (octaves)" value={p.filter.envAmount} {...L.envAmount}
            bipolar defaultValue={2} format={fmtSigned(' oct', 1)} onChange={(envAmount) => setFilter({ envAmount })} />
          <Knob label="Key" title="Key tracking: cutoff follows the note" value={p.filter.keyTrack} {...L.keyTrack}
            defaultValue={0.5} format={fmtPct} onChange={(keyTrack) => setFilter({ keyTrack })} />
        </Section>
        {env('filterEnv', 'Filter env')}
        {env('ampEnv', 'Amp env')}
        <Section title="Pitch env">
          <Knob label="Amt" title="Pitch drop at note start (semitones)" value={p.pitchEnv.amount}
            {...L.pitchAmount} bipolar step={1} defaultValue={0} format={fmtSigned(' st')}
            onChange={(amount) => set({ pitchEnv: { ...p.pitchEnv, amount } })} />
          <Knob label="Time" value={p.pitchEnv.decay} {...L.pitchDecay} log defaultValue={0.05} format={fmtTime}
            onChange={(decay) => set({ pitchEnv: { ...p.pitchEnv, decay } })} />
        </Section>
        <Section title="Voice">
          <div className="seg vertical">
            <button className={`seg-btn${!p.mono ? ' active' : ''}`} onClick={() => set({ mono: false })}
              title="Several notes at once (chords)">
              Poly
            </button>
            <button className={`seg-btn${p.mono ? ' active' : ''}`} onClick={() => set({ mono: true })}
              title="One note at a time; touching notes glide">
              Mono
            </button>
          </div>
          <Knob label="Glide" title="Glide time between touching notes (mono)" value={p.glide} {...L.glide}
            defaultValue={0.05} format={fmtTime} onChange={(glide) => set({ glide })} />
        </Section>
      </div>
    </div>
  )
}
