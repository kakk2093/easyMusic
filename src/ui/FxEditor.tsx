import { MIX_LIMITS, EFFECT_LABELS, type Effect } from '../audio/mixTypes'
import { store } from '../state/app'
import { Knob } from './Knob'

const fmtDb = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`
const fmtHz = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz` : `${Math.round(hz)} Hz`)
const fmtTime = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`)
const fmtPct = (v: number) => `${Math.round(v * 100)}%`

/** Knobs of one insert effect. */
export function FxEditor({ target, fx, channelName }: { target: string; fx: Effect; channelName: string }) {
  const L = MIX_LIMITS
  const set = (patch: Partial<Effect>) => store.updateFx(target, fx.id, patch)

  let controls: React.ReactNode
  switch (fx.type) {
    case 'eq':
      controls = (
        <>
          <Knob label="Low" title="Low shelf, 120 Hz" value={fx.low} {...L.eqGain} bipolar defaultValue={0}
            format={fmtDb} onChange={(low) => set({ low })} />
          <Knob label="Mid" value={fx.mid} {...L.eqGain} bipolar defaultValue={0} format={fmtDb}
            onChange={(mid) => set({ mid })} />
          <Knob label="Freq" title="Mid frequency" value={fx.midFreq} {...L.midFreq} log defaultValue={1000}
            format={fmtHz} onChange={(midFreq) => set({ midFreq })} />
          <Knob label="High" title="High shelf, 8 kHz" value={fx.high} {...L.eqGain} bipolar defaultValue={0}
            format={fmtDb} onChange={(high) => set({ high })} />
        </>
      )
      break
    case 'filter':
      controls = (
        <>
          <div className="seg vertical">
            {(['lowpass', 'highpass'] as const).map((mode) => (
              <button key={mode} className={`seg-btn${fx.mode === mode ? ' active' : ''}`} onClick={() => set({ mode })}>
                {mode === 'lowpass' ? 'LP' : 'HP'}
              </button>
            ))}
          </div>
          <Knob label="Cutoff" value={fx.cutoff} {...L.cutoff} log defaultValue={8000} format={fmtHz}
            onChange={(cutoff) => set({ cutoff })} />
          <Knob label="Reso" title="Resonance" value={fx.resonance} {...L.resonance} log defaultValue={0.7}
            format={(v) => v.toFixed(1)} onChange={(resonance) => set({ resonance })} />
        </>
      )
      break
    case 'compressor':
      controls = (
        <>
          <Knob label="Thresh" title="Threshold" value={fx.threshold} {...L.threshold} defaultValue={-18}
            format={fmtDb} onChange={(threshold) => set({ threshold })} />
          <Knob label="Ratio" value={fx.ratio} {...L.ratio} log defaultValue={4} format={(v) => `${v.toFixed(1)}:1`}
            onChange={(ratio) => set({ ratio })} />
          <Knob label="Attack" value={fx.attack} {...L.attack} log defaultValue={0.01} format={fmtTime}
            onChange={(attack) => set({ attack })} />
          <Knob label="Release" value={fx.release} {...L.release} log defaultValue={0.15} format={fmtTime}
            onChange={(release) => set({ release })} />
          <Knob label="Makeup" title="Make-up gain" value={fx.makeup} {...L.makeup} defaultValue={4} format={fmtDb}
            onChange={(makeup) => set({ makeup })} />
        </>
      )
      break
    case 'distortion':
      controls = (
        <>
          <Knob label="Drive" value={fx.drive} {...L.drive} defaultValue={0.3} format={fmtPct}
            onChange={(drive) => set({ drive })} />
          <Knob label="Tone" title="Low-pass after the distortion" value={fx.tone} {...L.tone} log defaultValue={6000}
            format={fmtHz} onChange={(tone) => set({ tone })} />
          <Knob label="Mix" title="Dry / wet" value={fx.mix} {...L.mix} defaultValue={0.5} format={fmtPct}
            onChange={(mix) => set({ mix })} />
        </>
      )
      break
  }

  return (
    <div className="fx-editor">
      <div className="syn-title">
        {channelName} · {EFFECT_LABELS[fx.type]} {fx.on ? '' : '(bypassed)'}
      </div>
      <div className="syn-controls">{controls}</div>
    </div>
  )
}
