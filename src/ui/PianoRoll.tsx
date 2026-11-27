import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { engine, store } from '../state/app'
import {
  NOTE_NAMES,
  SCALE_LABELS,
  SCALES,
  inScale,
  isBlackKey,
  isRoot,
  noteName,
  snapToScale,
  type NoteName,
  type ScaleName,
  type SongKey,
} from '../music/scale'
import { diffNotes } from '../helpers/draft'
import { DEFAULT_VELOCITY, type Note, type Pattern, type SynthTrack } from '../song/types'
import { usePlayhead } from './hooks'

interface PianoRollProps {
  track: SynthTrack
  pattern: Pattern
  songKey: SongKey
  /** Helper draft notes for this track and pattern (shown as outlines). */
  draft?: Note[]
}

const ROW_H = 15
const LOW = 24 // C1
const HIGH = 96 // C7
const EDGE_PX = 6
const VELOCITY_H = 64
const LENGTHS = [
  { steps: 1, label: '1/16' },
  { steps: 2, label: '1/8' },
  { steps: 4, label: '1/4' },
  { steps: 8, label: '1/2' },
  { steps: 16, label: '1 bar' },
]

type DragMode = 'create' | 'move' | 'resize' | 'erase'

interface DragState {
  mode: DragMode
  index: number
  startX: number
  startY: number
  moved: boolean
  /** Fractional step offset between the pointer and the note start (move). */
  grab: number
  lastPitch: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Notes of the track in the current pattern, read fresh from the store (not from a stale render). */
function currentNotes(trackId: string): Note[] {
  return store.currentPattern().notes[trackId] ?? []
}

/**
 * Piano roll for one synth track, all mouse:
 * - click empty space: add a note (drag right to set its length)
 * - drag a note: move it in time and pitch; drag its right edge: change length
 * - click a note without moving: remove it; right click / right drag: remove
 * - velocity lane below: drag bars up/down
 * - click a key on the left to hear the pitch
 * Rows of the song key are highlighted; "Snap to key" keeps new and moved notes in the key,
 * "Key only" hides the other rows.
 */
export function PianoRoll({ track, pattern, songKey, draft }: PianoRollProps) {
  const playhead = usePlayhead()
  const [snap, setSnap] = useState(true)
  const [fold, setFold] = useState(false)
  const [noteLength, setNoteLength] = useState(2)
  const [gridWidth, setGridWidth] = useState(600)
  const gridRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const drag = useRef<DragState | null>(null)
  const velDrag = useRef(false)

  const notes = useMemo(() => pattern.notes[track.id] ?? [], [pattern, track.id])
  const ghost = useMemo(() => (draft ? diffNotes(notes, draft) : null), [draft, notes])
  const length = pattern.length
  const sw = gridWidth / length

  // Visible rows, top = highest pitch. In "key only" mode keep rows that hold notes, too.
  const rows = useMemo(() => {
    const used = new Set([...notes, ...(ghost?.added ?? [])].map((n) => n.pitch))
    const out: number[] = []
    for (let p = HIGH; p >= LOW; p--) if (!fold || inScale(p, songKey) || used.has(p)) out.push(p)
    return out
  }, [fold, songKey, notes, ghost])
  const rowOf = useMemo(() => new Map(rows.map((p, i) => [p, i])), [rows])

  useLayoutEffect(() => {
    const el = gridRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setGridWidth(el.clientWidth))
    ro.observe(el)
    setGridWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  // Scroll to the notes of the track (or around C3) when switching tracks or folding.
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const list = currentNotes(track.id)
    const target = list.length ? Math.round(list.reduce((a, n) => a + n.pitch, 0) / list.length) : 48
    const idx = rows.findIndex((p) => p <= target)
    body.scrollTop = Math.max(0, (idx < 0 ? rows.length / 2 : idx) * ROW_H - body.clientHeight / 2)
    // Only on track / fold change, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track.id, fold])

  const preview = (pitch: number, velocity = DEFAULT_VELOCITY) =>
    engine.previewSynthNote(track.id, track.synth, pitch, velocity)

  /** Pointer position -> fractional step and pitch of the row. */
  const locate = (e: { clientX: number; clientY: number }) => {
    const rect = gridRef.current!.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    const row = clamp(Math.floor(y / ROW_H), 0, rows.length - 1)
    return { stepF: clamp(x / sw, 0, length - 0.001), pitch: rows[row], x }
  }

  const snapPitch = (p: number) => (snap && !fold ? snapToScale(p, songKey) : p)

  /** Topmost note under the pointer, and whether the pointer is on its right edge. */
  const hit = (stepF: number, pitch: number): { index: number; edge: boolean } | null => {
    const list = currentNotes(track.id)
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i]
      if (n.pitch === pitch && stepF >= n.start && stepF < n.start + n.length) {
        const edgeX = (n.start + n.length) * sw
        return { index: i, edge: edgeX - stepF * sw <= EDGE_PX }
      }
    }
    return null
  }

  const updateNote = (index: number, patch: Partial<Note>) => {
    const list = currentNotes(track.id).slice()
    if (!list[index]) return
    list[index] = { ...list[index], ...patch }
    store.setNotes(track.id, list)
  }

  const removeNote = (index: number) => {
    store.setNotes(
      track.id,
      currentNotes(track.id).filter((_, i) => i !== index),
    )
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 2) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const { stepF, pitch } = locate(e)
    const h = hit(stepF, pitch)
    const base = { startX: e.clientX, startY: e.clientY, moved: false, grab: 0, lastPitch: pitch }

    if (e.button === 2) {
      drag.current = { ...base, mode: 'erase', index: -1 }
      if (h) removeNote(h.index)
      return
    }
    if (h) {
      const n = currentNotes(track.id)[h.index]
      drag.current = { ...base, mode: h.edge ? 'resize' : 'move', index: h.index, grab: stepF - n.start }
      preview(n.pitch, n.velocity)
      return
    }
    // Clicking a draft outline takes that note as the draft wrote it.
    const g = ghost?.added.find((n) => n.pitch === pitch && stepF >= n.start && stepF < n.start + n.length)
    if (g) {
      store.setNotes(track.id, [...currentNotes(track.id), g])
      preview(g.pitch, g.velocity)
      return
    }
    const p = snapPitch(pitch)
    const start = Math.floor(stepF)
    const note: Note = { start, length: Math.min(noteLength, length - start), pitch: p, velocity: DEFAULT_VELOCITY }
    const list = [...currentNotes(track.id), note]
    store.setNotes(track.id, list)
    drag.current = { ...base, mode: 'create', index: list.length - 1, lastPitch: p }
    preview(p)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const { stepF, pitch } = locate(e)
    if (!d) {
      // Hover feedback: resize cursor on note edges.
      const h = hit(stepF, pitch)
      e.currentTarget.style.cursor = h ? (h.edge ? 'ew-resize' : 'grab') : 'crosshair'
      return
    }
    if (Math.abs(e.clientX - d.startX) > 3 || Math.abs(e.clientY - d.startY) > 3) d.moved = true

    if (d.mode === 'erase') {
      const h = hit(stepF, pitch)
      if (h) removeNote(h.index)
      return
    }
    const n = currentNotes(track.id)[d.index]
    if (!n) return
    if (d.mode === 'create' || d.mode === 'resize') {
      if (!d.moved) return
      const len = clamp(Math.ceil(stepF - n.start + (d.mode === 'resize' ? 0.25 : 0)), 1, length - n.start)
      if (len !== n.length) updateNote(d.index, { length: len })
    } else if (d.mode === 'move') {
      if (!d.moved) return
      const start = clamp(Math.round(stepF - d.grab), 0, length - n.length)
      const p = snapPitch(pitch)
      if (start !== n.start || p !== n.pitch) updateNote(d.index, { start, pitch: p })
      if (p !== d.lastPitch) {
        d.lastPitch = p
        preview(p, n.velocity)
      }
    }
  }

  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const n = currentNotes(track.id)[d.index]
    if (d.mode === 'move' && !d.moved) removeNote(d.index)
    // The length you draw or stretch becomes the length of the next new note.
    if ((d.mode === 'create' || d.mode === 'resize') && d.moved && n) setNoteLength(n.length)
  }

  // ---------- velocity lane ----------

  const setVelocityAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const step = Math.floor((e.clientX - rect.left) / sw)
    const v = Math.round(clamp(1 - (e.clientY - rect.top) / rect.height, 0.05, 1) * 100) / 100
    const list = currentNotes(track.id)
    if (!list.some((n) => n.start === step && n.velocity !== v)) return
    // All notes starting on that step (a chord) get the same velocity.
    store.setNotes(
      track.id,
      list.map((n) => (n.start === step ? { ...n, velocity: v } : n)),
    )
  }

  const rootIdx = NOTE_NAMES.indexOf(songKey.root)

  return (
    <div className="piano-roll">
      <div className="pr-toolbar">
        <label className="pr-field" title="Key of the whole song">
          Key
          <select value={songKey.root} onChange={(e) => store.setKey({ root: e.target.value as NoteName })}>
            {NOTE_NAMES.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <select value={songKey.scale} onChange={(e) => store.setKey({ scale: e.target.value as ScaleName })}>
            {(Object.keys(SCALES) as ScaleName[]).map((s) => (
              <option key={s} value={s}>
                {SCALE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <button
          className={`chip${snap ? ' active' : ''}`}
          title="New and moved notes stay in the key"
          onClick={() => setSnap(!snap)}
        >
          Snap to key
        </button>
        <button
          className={`chip${fold ? ' active' : ''}`}
          title="Show only the rows of the key"
          onClick={() => setFold(!fold)}
        >
          Key only
        </button>
        <div className="seg" title="Length of new notes (stretching a note changes it too)">
          {LENGTHS.map((l) => (
            <button
              key={l.steps}
              className={`seg-btn${noteLength === l.steps ? ' active' : ''}`}
              onClick={() => setNoteLength(l.steps)}
            >
              {l.label}
            </button>
          ))}
        </div>
        <button
          className="btn small"
          title="Remove all notes of this track"
          onClick={() => store.setNotes(track.id, [])}
          disabled={notes.length === 0}
        >
          Clear notes
        </button>
      </div>

      <div className="pr-body" ref={bodyRef}>
        <div className="pr-inner" style={{ height: rows.length * ROW_H }}>
          <div className="pr-keys">
            {rows.map((p) => (
              <div
                key={p}
                className={`pr-key${isBlackKey(p) ? ' black' : ''}${isRoot(p, songKey) ? ' root' : ''}${inScale(p, songKey) ? ' in' : ''}`}
                style={{ height: ROW_H }}
                onPointerDown={(e) => {
                  if (e.button === 0) preview(p)
                }}
                title={noteName(p)}
              >
                {(fold || (p - rootIdx) % 12 === 0 || p % 12 === 0) && noteName(p)}
              </div>
            ))}
          </div>
          <div
            ref={gridRef}
            className="pr-grid"
            style={{ ['--sw' as string]: `${sw}px` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onContextMenu={(e) => e.preventDefault()}
          >
            {rows.map((p) => (
              <div
                key={p}
                className={`pr-row${inScale(p, songKey) ? ' in' : ''}${isRoot(p, songKey) ? ' root' : ''}${isBlackKey(p) ? ' black' : ''}`}
                style={{ height: ROW_H }}
              />
            ))}
            <div className="pr-lines" />
            {playhead >= 0 && <div className="pr-playhead" style={{ left: playhead * sw }} />}
            {ghost?.added.map((n, i) => {
              const row = rowOf.get(n.pitch)
              if (row === undefined) return null
              return (
                <div
                  key={`g${i}`}
                  className="pr-ghost"
                  style={{
                    left: n.start * sw + 1,
                    top: row * ROW_H + 1,
                    width: Math.max(4, n.length * sw - 2),
                    height: ROW_H - 2,
                  }}
                />
              )
            })}
            {notes.map((n, i) => {
              const row = rowOf.get(n.pitch)
              if (row === undefined) return null
              return (
                <div
                  key={i}
                  className={`pr-note${inScale(n.pitch, songKey) ? '' : ' out'}${
                    playhead >= n.start && playhead < n.start + n.length ? ' playing' : ''
                  }${ghost?.removed.has(i) ? ' ghost-remove' : ghost?.changed.has(i) ? ' ghost-change' : ''}`}
                  style={{
                    left: n.start * sw + 1,
                    top: row * ROW_H + 1,
                    width: Math.max(4, n.length * sw - 2),
                    height: ROW_H - 2,
                    opacity: 0.45 + 0.55 * n.velocity,
                  }}
                  title={`${noteName(n.pitch)} · ${n.length} step${n.length > 1 ? 's' : ''} · velocity ${Math.round(n.velocity * 100)}%`}
                >
                  {n.length * sw > 34 && <span>{noteName(n.pitch)}</span>}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <div className="pr-velocity">
        <div className="pr-vel-label">Velocity</div>
        <div
          className="pr-vel-lane"
          style={{ height: VELOCITY_H, ['--sw' as string]: `${sw}px` }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            velDrag.current = true
            setVelocityAt(e)
          }}
          onPointerMove={(e) => {
            if (velDrag.current) setVelocityAt(e)
          }}
          onPointerUp={() => {
            velDrag.current = false
          }}
        >
          <div className="pr-lines" />
          {notes.map((n, i) => (
            <div
              key={i}
              className="pr-vel-bar"
              style={{ left: n.start * sw + 2, width: Math.max(3, Math.min(10, sw - 4)), height: `${n.velocity * 100}%` }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
