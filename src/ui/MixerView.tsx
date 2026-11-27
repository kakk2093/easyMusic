import { useState } from 'react'
import { EFFECT_LABELS, EFFECT_TYPES, MIX_LIMITS, type EffectType, type Sends, type Sidechain } from '../audio/mixTypes'
import { store } from '../state/app'
import { LIMITS, type MixerState } from '../song/types'
import { Fader } from './Fader'
import { FxEditor } from './FxEditor'
import { useAppState } from './hooks'
import { Knob } from './Knob'

const fmtPct = (v: number) => `${Math.round(v * 100)}%`
const fmtPan = (v: number) => (Math.abs(v) < 0.005 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`)
const fmtTime = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`)
const fmtHz = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${Math.round(hz)} Hz`)
const DELAY_LABELS: Record<number, string> = { 1: '1/16', 2: '1/8', 3: '1/8.', 4: '1/4', 6: '1/4.', 8: '1/2' }

interface Selection {
  target: string
  id: string
}

/** Insert slots of a channel: click to edit, toggle bypass, reorder, remove, add. */
function FxSlots(props: { target: string; selection: Selection | null; onSelect: (s: Selection | null) => void }) {
  const { target, selection, onSelect } = props
  const fx = useAppState((s) =>
    target === 'drums'
      ? s.song.mixer.drums.fx
      : target === 'master'
        ? s.song.mixer.master.fx
        : (s.song.tracks.find((t) => t.id === target)?.fx ?? null),
  )
  if (!fx) return null
  return (
    <div className="fx-slots">
      {fx.map((f, i) => {
        const selected = selection?.target === target && selection.id === f.id
        return (
          <div key={f.id} className={`fx-slot${selected ? ' selected' : ''}${f.on ? '' : ' off'}`}>
            <button
              className={`fx-power${f.on ? ' on' : ''}`}
              title={f.on ? 'Bypass' : 'Turn on'}
              onClick={() => store.updateFx(target, f.id, { on: !f.on })}
            />
            <button className="fx-name" onClick={() => onSelect(selected ? null : { target, id: f.id })}
              title="Edit this effect">
              {EFFECT_LABELS[f.type]}
            </button>
            <div className="fx-tools">
              <button className="icon-btn" title="Move up" disabled={i === 0} onClick={() => store.moveFx(target, f.id, -1)}>
                ▴
              </button>
              <button className="icon-btn" title="Move down" disabled={i === fx.length - 1}
                onClick={() => store.moveFx(target, f.id, 1)}>
                ▾
              </button>
              <button
                className="icon-btn"
                title="Remove"
                onClick={() => {
                  store.removeFx(target, f.id)
                  if (selected) onSelect(null)
                }}
              >
                ×
              </button>
            </div>
          </div>
        )
      })}
      {fx.length < 8 && (
        <select
          className="fx-add"
          value=""
          title="Add an insert effect"
          onChange={(e) => {
            const id = store.addFx(target, e.target.value as EffectType)
            if (id) onSelect({ target, id })
          }}
        >
          <option value="">+ FX</option>
          {EFFECT_TYPES.map((t) => (
            <option key={t} value={t}>
              {EFFECT_LABELS[t]}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

interface StripProps {
  id: string
  name: string
  kind: 'drums' | 'track' | 'return' | 'master'
  volume: number
  onVolume: (db: number) => void
  pan?: number
  onPan?: (v: number) => void
  mute?: boolean
  onMute?: () => void
  solo?: boolean
  onSolo?: () => void
  sends?: Sends
  onSends?: (s: Sends) => void
  sidechain?: Sidechain
  onSidechain?: (s: Sidechain) => void
  fxTarget?: string
  selection: Selection | null
  onSelect: (s: Selection | null) => void
  children?: React.ReactNode
}

function Strip(p: StripProps) {
  return (
    <div className={`strip strip-${p.kind}`}>
      <div className="strip-name" title={p.name}>
        {p.name}
      </div>
      {p.fxTarget ? <FxSlots target={p.fxTarget} selection={p.selection} onSelect={p.onSelect} /> : <div className="fx-slots" />}
      <div className="strip-knobs">
        {p.children}
        {p.sends && p.onSends && (
          <>
            <Knob label="Rev" title="Reverb send" value={p.sends.reverb} {...MIX_LIMITS.send} defaultValue={0}
              format={fmtPct} onChange={(reverb) => p.onSends!({ ...p.sends!, reverb })} />
            <Knob label="Dly" title="Delay send" value={p.sends.delay} {...MIX_LIMITS.send} defaultValue={0}
              format={fmtPct} onChange={(delay) => p.onSends!({ ...p.sends!, delay })} />
          </>
        )}
        {p.sidechain && p.onSidechain && (
          <>
            <Knob label="Duck" title="Sidechain: how much the trigger pad pushes this channel down"
              value={p.sidechain.amount} {...MIX_LIMITS.duckAmount} defaultValue={0} format={fmtPct}
              onChange={(amount) => p.onSidechain!({ ...p.sidechain!, amount })} />
            <Knob label="Rel" title="Sidechain release: how fast the level comes back"
              value={p.sidechain.release} {...MIX_LIMITS.duckRelease} log defaultValue={0.2} format={fmtTime}
              onChange={(release) => p.onSidechain!({ ...p.sidechain!, release })} />
          </>
        )}
        {p.onPan && (
          <Knob label="Pan" value={p.pan ?? 0} {...LIMITS.pan} bipolar defaultValue={0} format={fmtPan}
            onChange={p.onPan} />
        )}
      </div>
      <Fader value={p.volume} onChange={p.onVolume} meter={p.id} defaultValue={0} />
      <div className="strip-buttons">
        {p.onMute && (
          <button className={`toggle mute${p.mute ? ' active' : ''}`} title="Mute" onClick={p.onMute}>
            M
          </button>
        )}
        {p.onSolo && (
          <button className={`toggle solo${p.solo ? ' active' : ''}`} title="Solo" onClick={p.onSolo}>
            S
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * Mixer: drum bus, synth channels, reverb and delay returns, master.
 * Signal per channel: inserts -> sidechain duck -> fader -> pan -> sends (post-fader).
 */
export function MixerView() {
  const tracks = useAppState((s) => s.song.tracks)
  const pads = useAppState((s) => s.song.pads)
  const mixer = useAppState((s) => s.song.mixer)
  const [selection, setSelection] = useState<Selection | null>(null)
  const m = mixer
  const update = (fn: (m: MixerState) => MixerState) => store.updateMixer(fn)

  const selectedFx = selection ? store.getFx(selection.target).find((f) => f.id === selection.id) : undefined
  const channelName = (target: string) =>
    target === 'drums' ? 'Drums' : target === 'master' ? 'Master' : (tracks.find((t) => t.id === target)?.name ?? '')
  const common = { selection, onSelect: setSelection }

  return (
    <div className="mixer">
      <div className="mixer-bar">
        <label className="pr-field" title="Every hit of this pad ducks the channels with a Duck amount (house pump)">
          Sidechain trigger
          <select
            value={m.sidechainSource ?? ''}
            onChange={(e) => update((x) => ({ ...x, sidechainSource: e.target.value || null }))}
          >
            <option value="">none</option>
            {pads.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <span className="rack-hint">
          Pad sends (Rev / Dly) are on each pad in the drum rack · drag faders, double-click = 0 dB
        </span>
      </div>

      <div className="strips">
        <Strip
          id="drums"
          name="Drums"
          kind="drums"
          fxTarget="drums"
          volume={m.drums.volume}
          onVolume={(volume) => update((x) => ({ ...x, drums: { ...x.drums, volume } }))}
          pan={m.drums.pan}
          onPan={(pan) => update((x) => ({ ...x, drums: { ...x.drums, pan } }))}
          mute={m.drums.mute}
          onMute={() => update((x) => ({ ...x, drums: { ...x.drums, mute: !x.drums.mute } }))}
          sidechain={m.drums.sidechain}
          onSidechain={(sidechain) => update((x) => ({ ...x, drums: { ...x.drums, sidechain } }))}
          {...common}
        />
        {tracks.map((t) => (
          <Strip
            key={t.id}
            id={t.id}
            name={t.name}
            kind="track"
            fxTarget={t.id}
            volume={t.volume}
            onVolume={(volume) => store.updateTrack(t.id, { volume })}
            pan={t.pan}
            onPan={(pan) => store.updateTrack(t.id, { pan })}
            mute={t.mute}
            onMute={() => store.updateTrack(t.id, { mute: !t.mute })}
            solo={t.solo}
            onSolo={() => store.updateTrack(t.id, { solo: !t.solo })}
            sends={t.sends}
            onSends={(sends) => store.updateTrack(t.id, { sends })}
            sidechain={t.sidechain}
            onSidechain={(sidechain) => store.updateTrack(t.id, { sidechain })}
            {...common}
          />
        ))}
        <Strip
          id="reverb"
          name="Reverb"
          kind="return"
          volume={m.reverb.volume}
          onVolume={(volume) => update((x) => ({ ...x, reverb: { ...x.reverb, volume } }))}
          mute={m.reverb.mute}
          onMute={() => update((x) => ({ ...x, reverb: { ...x.reverb, mute: !x.reverb.mute } }))}
          {...common}
        >
          <Knob label="Decay" value={m.reverb.decay} {...MIX_LIMITS.reverbDecay} log defaultValue={2.2} format={fmtTime}
            onChange={(decay) => update((x) => ({ ...x, reverb: { ...x.reverb, decay } }))} />
          <Knob label="Pre" title="Pre-delay" value={m.reverb.predelay} {...MIX_LIMITS.predelay} defaultValue={0.02}
            format={fmtTime} onChange={(predelay) => update((x) => ({ ...x, reverb: { ...x.reverb, predelay } }))} />
          <Knob label="Damp" title="Damping: darker tail" value={m.reverb.damping} {...MIX_LIMITS.damping} log
            defaultValue={7000} format={fmtHz}
            onChange={(damping) => update((x) => ({ ...x, reverb: { ...x.reverb, damping } }))} />
        </Strip>
        <Strip
          id="delay"
          name="Delay"
          kind="return"
          volume={m.delay.volume}
          onVolume={(volume) => update((x) => ({ ...x, delay: { ...x.delay, volume } }))}
          mute={m.delay.mute}
          onMute={() => update((x) => ({ ...x, delay: { ...x.delay, mute: !x.delay.mute } }))}
          {...common}
        >
          <select
            className="delay-time"
            title="Delay time, follows the tempo"
            value={m.delay.time}
            onChange={(e) => update((x) => ({ ...x, delay: { ...x.delay, time: Number(e.target.value) } }))}
          >
            {MIX_LIMITS.delaySteps.map((s) => (
              <option key={s} value={s}>
                {DELAY_LABELS[s]}
              </option>
            ))}
          </select>
          <Knob label="Fdbk" title="Feedback" value={m.delay.feedback} {...MIX_LIMITS.feedback} defaultValue={0.35}
            format={fmtPct} onChange={(feedback) => update((x) => ({ ...x, delay: { ...x.delay, feedback } }))} />
          <Knob label="Damp" value={m.delay.damping} {...MIX_LIMITS.damping} log defaultValue={8000} format={fmtHz}
            onChange={(damping) => update((x) => ({ ...x, delay: { ...x.delay, damping } }))} />
          <button
            className={`chip${m.delay.pingPong ? ' active' : ''}`}
            title="Echoes bounce between left and right"
            onClick={() => update((x) => ({ ...x, delay: { ...x.delay, pingPong: !x.delay.pingPong } }))}
          >
            Ping-pong
          </button>
        </Strip>
        <Strip
          id="master"
          name="Master"
          kind="master"
          fxTarget="master"
          volume={m.master.volume}
          onVolume={(volume) => store.setMasterVolume(volume)}
          {...common}
        />
      </div>

      {selection && selectedFx ? (
        <FxEditor target={selection.target} fx={selectedFx} channelName={channelName(selection.target)} />
      ) : (
        <div className="fx-editor empty">Click an effect in a channel to edit it.</div>
      )}
    </div>
  )
}
