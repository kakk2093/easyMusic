import { memo, useState } from 'react'
import { store } from '../state/app'
import { LIMITS, type Note, type SynthTrack } from '../song/types'
import { Knob } from './Knob'

interface TrackRowProps {
  track: SynthTrack
  notes: Note[]
  length: number
  selected: boolean
  onSelect: (id: string) => void
}

const fmtDb = (v: number) => (v <= LIMITS.volume.min ? '-∞ dB' : `${v.toFixed(1)} dB`)
const fmtPan = (v: number) => (Math.abs(v) < 0.005 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`)

/** Tiny overview of a track's notes, drawn as an SVG. */
function NotesThumb({ notes, length }: { notes: Note[]; length: number }) {
  if (notes.length === 0) return <div className="thumb empty">no notes</div>
  const lo = Math.min(...notes.map((n) => n.pitch))
  const hi = Math.max(...notes.map((n) => n.pitch))
  const span = Math.max(hi - lo, 6)
  return (
    <svg className="thumb" viewBox={`0 0 ${length} ${span + 1}`} preserveAspectRatio="none">
      {notes.map((n, i) => (
        <rect key={i} x={n.start} y={hi - n.pitch + (span - (hi - lo)) / 2} width={n.length - 0.15} height={1} />
      ))}
    </svg>
  )
}

const TrackRow = memo(function TrackRow({ track, notes, length, selected, onSelect }: TrackRowProps) {
  const [renaming, setRenaming] = useState(false)
  return (
    <div className={`track-row${selected ? ' selected' : ''}${track.mute ? ' silenced' : ''}`}>
      <button className="track-main" onClick={() => onSelect(track.id)} onDoubleClick={() => setRenaming(true)}
        title="Click to edit in the piano roll, double-click to rename">
        {renaming ? (
          <input
            className="pad-rename"
            autoFocus
            defaultValue={track.name}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => {
              store.updateTrack(track.id, { name: e.currentTarget.value.trim() || track.name })
              setRenaming(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setRenaming(false)
            }}
          />
        ) : (
          <span className="pad-name">{track.name}</span>
        )}
        <NotesThumb notes={notes} length={length} />
      </button>
      <button className={`toggle mute${track.mute ? ' active' : ''}`} title="Mute"
        onClick={() => store.updateTrack(track.id, { mute: !track.mute })}>
        M
      </button>
      <button className={`toggle solo${track.solo ? ' active' : ''}`} title="Solo"
        onClick={() => store.updateTrack(track.id, { solo: !track.solo })}>
        S
      </button>
      <Knob label="Vol" title="Track volume" value={track.volume} {...LIMITS.volume} defaultValue={-6} format={fmtDb}
        onChange={(volume) => store.updateTrack(track.id, { volume })} />
      <Knob label="Pan" value={track.pan} {...LIMITS.pan} defaultValue={0} bipolar format={fmtPan}
        onChange={(pan) => store.updateTrack(track.id, { pan })} />
      <button className="icon-btn remove" title="Remove track" onClick={() => store.removeTrack(track.id)}>
        ×
      </button>
    </div>
  )
})

interface SynthTracksProps {
  tracks: SynthTrack[]
  notes: Record<string, Note[]>
  length: number
  selectedId: string | null
  onSelect: (id: string) => void
}

export function SynthTracks({ tracks, notes, length, selectedId, onSelect }: SynthTracksProps) {
  return (
    <div className="track-list">
      {tracks.map((t) => (
        <TrackRow key={t.id} track={t} notes={notes[t.id] ?? []} length={length} selected={t.id === selectedId}
          onSelect={onSelect} />
      ))}
      <button
        className="add-pad"
        disabled={tracks.length >= LIMITS.maxTracks}
        onClick={() => {
          const id = store.addTrack('Pluck')
          if (id) onSelect(id)
        }}
        title={`Add a synth track (up to ${LIMITS.maxTracks})`}
      >
        + Add synth
      </button>
    </div>
  )
}
