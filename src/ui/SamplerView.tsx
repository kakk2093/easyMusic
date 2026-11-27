import { useRef, useState, useSyncExternalStore } from 'react'
import { encodeWav } from '../audio/wav'
import { renderPattern, type ResampleSource } from '../song/render'
import { LIMITS } from '../song/types'
import { engine, library, samples, slicer, store } from '../state/app'
import { LIBRARY_DRAG_TYPE } from '../state/library'
import { useAppState } from './hooks'
import { Knob } from './Knob'
import type { LibraryDrag } from './LibraryPanel'
import { Waveform } from './Waveform'

const isAudio = (f: File) => f.type.startsWith('audio/') || /\.(wav|wave|aif|aiff|mp3|ogg|flac)$/i.test(f.name)

/** Slicer (chop a loop onto pads) and resampler (bounce the current pattern to audio). */
export function SamplerView({ onMessage }: { onMessage: (m: string) => void }) {
  const state = useSyncExternalStore(slicer.subscribe, slicer.getState)
  const pads = useAppState((s) => s.song.pads.length)
  const tracks = useAppState((s) => s.song.tracks)
  const pattern = useAppState((s) => s.song.patterns.find((p) => p.id === s.currentPatternId) ?? s.song.patterns[0])
  const [writePattern, setWritePattern] = useState(true)
  const [bars, setBars] = useState<number | null>(null)
  const [dropping, setDropping] = useState(false)
  const [resampleSource, setResampleSource] = useState('all')
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const src = state.source
  const info = slicer.loopInfo()
  const chosenBars = bars ?? Math.min(4, info?.bars ?? 1)
  const regions = slicer.regions()
  const room = LIMITS.maxPads - pads

  const loadFile = async (f: File) => {
    if (!isAudio(f)) return onMessage(`"${f.name}" is not an audio file`)
    try {
      await slicer.load(f.name, await f.arrayBuffer())
      setBars(null)
      onMessage(`Loaded ${f.name} into the slicer`)
    } catch (e) {
      onMessage(`Cannot decode ${f.name}: ${(e as Error).message}`)
    }
  }

  const resample = async (target: 'pad' | 'slicer') => {
    const source: ResampleSource =
      resampleSource === 'all' ? 'all' : resampleSource === 'drums' ? 'drums' : { track: resampleSource }
    if (target === 'pad' && room <= 0) return onMessage(`The drum rack is full (${LIMITS.maxPads} pads): remove a pad first`)
    setBusy(true)
    try {
      const st = store.getState()
      const buffer = await renderPattern(st.song, pattern.id, source, (id) => engine.getBuffer(id))
      const label = resampleSource === 'all' ? '' : resampleSource === 'drums' ? '-drums' : `-${tracks.find((t) => t.id === resampleSource)?.name ?? 'track'}`
      const name = `resample-${pattern.name}${label}.wav`.replace(/[<>:"/\\|?*\s]+/g, '_')
      const wav = encodeWav(buffer)
      const file = new File([wav], name, { type: 'audio/wav' })
      library.addFiles([file])
      if (target === 'slicer') {
        await slicer.load(name, wav)
        setBars(null)
        onMessage(`Resampled "${pattern.name}" into the slicer (${buffer.duration.toFixed(2)} s)`)
      } else {
        const id = store.addPad()
        if (!id) return onMessage(`The drum rack is full (${LIMITS.maxPads} pads)`)
        await samples.assignFile(id, file)
        onMessage(`Resampled "${pattern.name}" onto a new pad (${buffer.duration.toFixed(2)} s)`)
      }
    } catch (e) {
      onMessage(`Resample failed: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sampler">
      <section
        className={`card slicer${dropping ? ' dropping' : ''}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files') && !e.dataTransfer.types.includes(LIBRARY_DRAG_TYPE)) return
          e.preventDefault()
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
            if (d.kind === 'file') void library.getFile(d.id).then(loadFile)
            return
          }
          const f = e.dataTransfer.files[0]
          if (f) void loadFile(f)
        }}
      >
        <div className="card-head">
          <span className="syn-title">Slicer</span>
          {src ? (
            <span className="slicer-name">
              {src.fileName} · {src.buffer.duration.toFixed(2)} s · {regions.length} slices
            </span>
          ) : (
            <span className="rack-hint">drop a loop or break here, or double-click a sample in the library</span>
          )}
          <button className="btn small" onClick={() => fileInput.current?.click()}>
            Open file…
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
        </div>

        {src && (
          <>
            <div className="slicer-tools">
              <Knob
                label="Sens"
                title="Sensitivity of the transient detection"
                value={state.sensitivity}
                min={0}
                max={1}
                defaultValue={0.5}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => slicer.setSensitivity(v)}
              />
              <button className="btn small" onClick={() => slicer.autoDetect()} title="Put markers at the hits">
                Detect hits
              </button>
              <span className="rack-hint">or equal:</span>
              <div className="seg">
                {[4, 8, 16].map((n) => (
                  <button key={n} className="seg-btn" onClick={() => slicer.divide(n)}>
                    {n}
                  </button>
                ))}
              </div>
              {info && (
                <span className="slicer-info">
                  ≈ {info.bars} bar{info.bars > 1 ? 's' : ''} at {info.loopBpm.toFixed(1)} BPM
                  <button
                    className="btn small"
                    title="Set the song tempo so the loop fits its bars exactly"
                    onClick={() => store.setBpm(Math.round(info.loopBpm * 100) / 100)}
                  >
                    Use this tempo
                  </button>
                </span>
              )}
            </div>
            <Waveform
              buffer={src.buffer}
              markers={state.markers}
              onMarkers={(m) => slicer.setMarkers(m)}
              onSlice={(i) => slicer.preview(i)}
            />
            <div className="slicer-help rack-hint">
              Click a slice to hear it · drag a marker to move it · double-click to add a marker · right-click a marker to
              remove it
            </div>
            <div className="slicer-tools">
              <label className="chip-check">
                <input type="checkbox" checked={writePattern} onChange={(e) => setWritePattern(e.target.checked)} />
                Write the slices into a new pattern of
              </label>
              <div className="seg">
                {[1, 2, 4].map((b) => (
                  <button
                    key={b}
                    className={`seg-btn${chosenBars === b ? ' active' : ''}`}
                    onClick={() => setBars(b)}
                    disabled={!writePattern}
                  >
                    {b} bar{b > 1 ? 's' : ''}
                  </button>
                ))}
              </div>
              <button
                className="btn primary"
                disabled={room <= 0}
                onClick={() => onMessage(slicer.toPads({ writePattern, bars: chosenBars }))}
                title={room > 0 ? `Adds up to ${room} pads` : 'The drum rack is full'}
              >
                Slice to pads ({Math.min(room, regions.length)})
              </button>
            </div>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <span className="syn-title">Resample</span>
          <span className="rack-hint">bounce one pass of “{pattern.name}” to audio</span>
        </div>
        <div className="slicer-tools">
          <label className="pr-field">
            What
            <select value={resampleSource} onChange={(e) => setResampleSource(e.target.value)}>
              <option value="all">Everything</option>
              <option value="drums">Drums only</option>
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <button className="btn" disabled={busy} onClick={() => void resample('pad')}>
            → New pad
          </button>
          <button className="btn" disabled={busy} onClick={() => void resample('slicer')}>
            → Slicer
          </button>
          <span className="rack-hint">With effects and sidechain, as you hear it. The file also appears in the library.</span>
        </div>
      </section>
    </div>
  )
}
