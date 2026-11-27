import { memo, useRef, useState } from 'react'
import { engine, library, samples, store } from '../state/app'
import { LIBRARY_DRAG_TYPE } from '../state/library'
import type { LibraryDrag } from './LibraryPanel'
import { LIMITS, type Pad } from '../song/types'
import type { SampleStatus } from '../state/store'
import { Knob } from './Knob'

interface PadStripProps {
  pad: Pad
  index: number
  status: SampleStatus | undefined
  anySolo: boolean
  onMessage: (msg: string) => void
}

const fmtDb = (v: number) => (v <= LIMITS.volume.min ? '-∞ dB' : `${v.toFixed(1)} dB`)
const fmtSemi = (v: number) => `${v > 0 ? '+' : ''}${v} st`
const fmtDecay = (v: number) => (v >= LIMITS.decay.max ? 'full' : v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`)
const fmtPct = (v: number) => `${Math.round(v * 100)}%`
const fmtPan = (v: number) => (Math.abs(v) < 0.005 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`)

function isAudioFile(f: File): boolean {
  return f.type.startsWith('audio/') || /\.(wav|wave|aif|aiff|mp3|ogg|flac)$/i.test(f.name)
}

/** One pad of the drum rack: audition button, sample drop target, M/S and knobs. */
export const PadStrip = memo(function PadStrip({ pad, index, status, anySolo, onMessage }: PadStripProps) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [dropping, setDropping] = useState(false)
  const [renaming, setRenaming] = useState(false)

  const loadFile = async (file: File) => {
    if (!isAudioFile(file)) {
      onMessage(`"${file.name}" is not an audio file`)
      return
    }
    try {
      await samples.assignFile(pad.id, file)
      onMessage(`Loaded "${file.name}" on pad ${index + 1}`)
    } catch (e) {
      onMessage(`Cannot load "${file.name}": ${(e as Error).message}`)
    }
  }

  const audition = () => {
    void engine.resume().then(() => engine.playVoice(pad, engine.now, 1))
  }

  const silenced = pad.mute || (anySolo && !pad.solo)
  const state = status?.state ?? 'ok'

  return (
    <div
      className={`pad-strip${dropping ? ' dropping' : ''}${silenced ? ' silenced' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files') && !e.dataTransfer.types.includes(LIBRARY_DRAG_TYPE)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setDropping(true)
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setDropping(false)
        const lib = e.dataTransfer.getData(LIBRARY_DRAG_TYPE)
        if (lib) {
          const d = JSON.parse(lib) as LibraryDrag
          if (d.kind === 'builtin') {
            samples.assignBuiltin(pad.id, d.name)
            onMessage(`Pad ${index + 1}: built-in ${d.name}`)
          } else {
            library
              .getFile(d.id)
              .then(loadFile)
              .catch((err: unknown) => onMessage(`Cannot load: ${(err as Error).message}`))
          }
          return
        }
        const file = e.dataTransfer.files[0]
        if (file) void loadFile(file)
      }}
    >
      <button
        className={`pad state-${state}`}
        onPointerDown={(e) => {
          if (e.button === 0) audition()
        }}
        onDoubleClick={() => setRenaming(true)}
        title={`${status?.message ?? 'Click to play, double-click to rename, drop a wav file here'}`}
      >
        <span className="pad-index">{index + 1}</span>
        {renaming ? (
          <input
            className="pad-rename"
            autoFocus
            defaultValue={pad.name}
            onPointerDown={(e) => e.stopPropagation()}
            onBlur={(e) => {
              store.updatePad(pad.id, { name: e.currentTarget.value.trim() || pad.name })
              setRenaming(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setRenaming(false)
            }}
          />
        ) : (
          <span className="pad-name">{pad.name}</span>
        )}
        <span className="pad-source">
          {state === 'loading'
            ? 'loading…'
            : state === 'missing'
              ? 'missing — drop file'
              : state === 'error'
                ? 'error'
                : state === 'empty' || !pad.sample
                  ? 'drop wav here'
                  : 'builtin' in pad.sample
                    ? 'built-in'
                    : 'file' in pad.sample
                      ? `${pad.sample.file.split('/').pop()}${pad.region ? ` · ${pad.region.start.toFixed(2)}–${pad.region.end.toFixed(2)} s` : ''}`
                      : 'url'}
        </span>
      </button>
      <button className="icon-btn" title="Load a sample file" onClick={() => fileInput.current?.click()}>
        ⤒
      </button>
      <input
        ref={fileInput}
        type="file"
        accept="audio/*,.wav"
        hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          if (f) void loadFile(f)
          e.currentTarget.value = ''
        }}
      />
      <button
        className={`toggle mute${pad.mute ? ' active' : ''}`}
        title="Mute"
        onClick={() => store.updatePad(pad.id, { mute: !pad.mute })}
      >
        M
      </button>
      <button
        className={`toggle solo${pad.solo ? ' active' : ''}`}
        title="Solo (Ctrl+click: solo only this pad)"
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey) {
            for (const p of store.getState().song.pads) store.updatePad(p.id, { solo: p.id === pad.id })
          } else {
            store.updatePad(pad.id, { solo: !pad.solo })
          }
        }}
      >
        S
      </button>
      <Knob
        label="Vol"
        title="Volume"
        value={pad.volume}
        min={LIMITS.volume.min}
        max={LIMITS.volume.max}
        defaultValue={-3}
        format={fmtDb}
        onChange={(v) => store.updatePad(pad.id, { volume: v })}
      />
      <Knob
        label="Pitch"
        value={pad.pitch}
        min={LIMITS.pitch.min}
        max={LIMITS.pitch.max}
        defaultValue={0}
        step={1}
        bipolar
        format={fmtSemi}
        onChange={(v) => store.updatePad(pad.id, { pitch: v })}
      />
      <Knob
        label="Decay"
        value={pad.decay}
        min={LIMITS.decay.min}
        max={LIMITS.decay.max}
        defaultValue={LIMITS.decay.max}
        log
        format={fmtDecay}
        onChange={(v) => store.updatePad(pad.id, { decay: v })}
      />
      <Knob
        label="Pan"
        value={pad.pan}
        min={LIMITS.pan.min}
        max={LIMITS.pan.max}
        defaultValue={0}
        bipolar
        format={fmtPan}
        onChange={(v) => store.updatePad(pad.id, { pan: v })}
      />
      <Knob
        label="Rev"
        title="Reverb send"
        value={pad.sends.reverb}
        min={0}
        max={1}
        defaultValue={0}
        format={fmtPct}
        onChange={(v) => store.updatePad(pad.id, { sends: { ...pad.sends, reverb: v } })}
      />
      <Knob
        label="Dly"
        title="Delay send"
        value={pad.sends.delay}
        min={0}
        max={1}
        defaultValue={0}
        format={fmtPct}
        onChange={(v) => store.updatePad(pad.id, { sends: { ...pad.sends, delay: v } })}
      />
      <button
        className="icon-btn remove"
        title="Remove pad"
        onClick={() => {
          samples.forget(pad.id)
          store.removePad(pad.id)
        }}
      >
        ×
      </button>
    </div>
  )
})
