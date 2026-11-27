import { useRef, useState } from 'react'
import { store, transport } from '../state/app'
import { SWING_LIMITS } from '../audio/mixTypes'
import { positionLabel } from '../song/arrangement'
import { LIMITS } from '../song/types'
import { exportWav } from '../state/projectActions'
import { supportsProjectFolders } from '../song/project'
import { newSong, openSongFiles, openSongFolder, saveSong } from '../state/projectActions'
import { useAppState, useIsPlaying, usePlayhead, useSongPlayhead } from './hooks'
import { Knob } from './Knob'

interface TransportBarProps {
  onMessage: (msg: string) => void
  projectName: string | null
  onProjectChange: () => void
}

/** BPM display: drag up/down (Shift = 0.1 steps), wheel, or double-click to type. */
function BpmField() {
  const bpm = useAppState((s) => s.song.bpm)
  const [editing, setEditing] = useState(false)
  const drag = useRef<{ y: number; bpm: number } | null>(null)

  if (editing) {
    return (
      <input
        className="bpm-input"
        autoFocus
        defaultValue={String(bpm)}
        onBlur={(e) => {
          const v = Number(e.currentTarget.value.replace(',', '.'))
          if (Number.isFinite(v) && v > 0) store.setBpm(v)
          setEditing(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') setEditing(false)
        }}
      />
    )
  }
  return (
    <div
      className="bpm"
      title="Tempo: drag up/down (Shift = fine), wheel, double-click to type"
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { y: e.clientY, bpm }
      }}
      onPointerMove={(e) => {
        if (!drag.current) return
        const dy = drag.current.y - e.clientY
        const raw = drag.current.bpm + (e.shiftKey ? dy * 0.05 : dy * 0.5)
        drag.current = { y: e.clientY, bpm: raw }
        store.setBpm(e.shiftKey ? Math.round(raw * 10) / 10 : Math.round(raw))
      }}
      onPointerUp={() => {
        drag.current = null
      }}
      onWheel={(e) => store.setBpm(bpm - Math.sign(e.deltaY) * (e.shiftKey ? 0.1 : 1))}
      onDoubleClick={() => setEditing(true)}
    >
      <span className="bpm-value">{bpm.toFixed(bpm % 1 ? 1 : 0)}</span>
      <span className="bpm-unit">BPM</span>
    </div>
  )
}

function Position() {
  const step = usePlayhead()
  const songStep = useSongPlayhead()
  const mode = useAppState((s) => s.playMode)
  return (
    <div className="position" title={mode === 'song' ? 'Song position: bar . beat . step' : 'Pattern position: bar . beat . step'}>
      {positionLabel(mode === 'song' ? songStep : step)}
    </div>
  )
}

function ModeSwitch() {
  const mode = useAppState((s) => s.playMode)
  return (
    <div className="seg" title="Pattern: loop the pattern being edited · Song: play the timeline">
      {(['pattern', 'song'] as const).map((m) => (
        <button key={m} className={`seg-btn${mode === m ? ' active' : ''}`} onClick={() => store.setPlayMode(m)}>
          {m === 'pattern' ? 'Pattern' : 'Song'}
        </button>
      ))}
    </div>
  )
}

export function TransportBar({ onMessage, projectName, onProjectChange }: TransportBarProps) {
  const playing = useIsPlaying()
  const master = useAppState((s) => s.song.mixer.master.volume)
  const swing = useAppState((s) => s.song.swing)
  const length = useAppState(
    (s) => (s.song.patterns.find((p) => p.id === s.currentPatternId) ?? s.song.patterns[0]).length,
  )
  const openInput = useRef<HTMLInputElement>(null)
  const folders = supportsProjectFolders()

  const run = (action: () => Promise<string>) => {
    action()
      .then((msg) => {
        onMessage(msg)
        onProjectChange()
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return // picker cancelled
        onMessage(`Error: ${(e as Error).message}`)
      })
  }

  return (
    <header className="transport">
      <div className="brand">
        easy<b>Music</b>
      </div>
      <div className="transport-group">
        <button
          className={`play-btn${playing ? ' playing' : ''}`}
          title="Play / Stop (Space)"
          onClick={() => transport.toggle()}
        >
          {playing ? '■' : '▶'}
        </button>
        <ModeSwitch />
        <BpmField />
        <Position />
        <div className="seg" title="Pattern length (growing repeats the pattern, shrinking cuts the end)">
          {LIMITS.patternLengths.map((len) => (
            <button
              key={len}
              className={`seg-btn${len === length ? ' active' : ''}`}
              onClick={() => store.setPatternLength(len)}
            >
              {len / 16} bar{len > 16 ? 's' : ''}
            </button>
          ))}
        </div>
      </div>
      <div className="transport-group">
        <Knob
          label="Swing"
          title="Swing: every second sixteenth comes later (50% = straight, 66% = triplet feel)"
          value={swing}
          min={SWING_LIMITS.min}
          max={SWING_LIMITS.max}
          defaultValue={50}
          format={(v) => `${v.toFixed(0)}%`}
          onChange={(v) => store.setSwing(v)}
        />
        <Knob
          label="Master"
          value={master}
          min={LIMITS.volume.min}
          max={LIMITS.volume.max}
          defaultValue={-3}
          format={(v) => (v <= LIMITS.volume.min ? '-∞ dB' : `${v.toFixed(1)} dB`)}
          onChange={(v) => store.setMasterVolume(v)}
        />
      </div>
      <div className="transport-group file-group">
        <span className="project-name" title="Project folder">
          {projectName ?? 'unsaved'}
        </span>
        <button
          className="btn"
          onClick={() => {
            newSong()
            onProjectChange()
            onMessage('New song')
          }}
        >
          New
        </button>
        {folders && (
          <button className="btn" title="Open a project folder with song.json" onClick={() => run(openSongFolder)}>
            Open folder…
          </button>
        )}
        <button
          className="btn"
          title="Open song.json together with its sample files"
          onClick={() => openInput.current?.click()}
        >
          Open files…
        </button>
        <input
          ref={openInput}
          type="file"
          multiple
          accept=".json,application/json,audio/*,.wav"
          hidden
          onChange={(e) => {
            const files = e.currentTarget.files
            if (files?.length) {
              const list = [...files]
              run(() => openSongFiles(list))
            }
            e.currentTarget.value = ''
          }}
        />
        <button
          className="btn primary"
          title={folders ? 'Save song.json and samples/ to the project folder (Ctrl+S)' : 'Download song.json (Ctrl+S)'}
          onClick={() => run(() => saveSong(false))}
        >
          Save
        </button>
        {folders && (
          <button className="btn" title="Save to another folder" onClick={() => run(() => saveSong(true))}>
            Save as…
          </button>
        )}
        <button
          className="btn"
          title="Render the song (or its loop region) to a 24-bit WAV file"
          onClick={() => {
            onMessage('Rendering WAV…')
            run(exportWav)
          }}
        >
          Export WAV
        </button>
      </div>
    </header>
  )
}
