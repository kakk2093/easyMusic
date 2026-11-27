import { useRef, useState } from 'react'
import { songEnd } from '../song/arrangement'
import { LIMITS, type Clip } from '../song/types'
import { store } from '../state/app'
import { useAppState, useSongPlayhead } from './hooks'
import { patternColor } from './patternColor'

const BAR = LIMITS.stepsPerBar
const LANE_H = 40
const EDGE_PX = 8
const MAX_BARS = LIMITS.maxSongSteps / BAR

type DragMode = 'create' | 'move' | 'resize' | 'erase'

interface DragState {
  mode: DragMode
  clipId: string
  startX: number
  startY: number
  moved: boolean
  /** Offset in steps between pointer and clip start (move). */
  grab: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * Song timeline, all mouse:
 * - click an empty lane: place the selected pattern (drag right to make it longer)
 * - drag a clip: move it (snaps to bars, Shift = beats); drag its right edge: length
 *   (longer than the pattern = it repeats)
 * - click a clip: select its pattern; double-click: open it in the Pattern tab
 * - right click / right drag: remove clips
 * - drag in the ruler: set the loop region; click the ruler: whole song
 */
export function ArrangementView({ onOpenPattern }: { onOpenPattern: () => void }) {
  const patterns = useAppState((s) => s.song.patterns)
  const arrangement = useAppState((s) => s.song.arrangement)
  const currentId = useAppState((s) => s.currentPatternId)
  const playMode = useAppState((s) => s.playMode)
  const songStep = useSongPlayhead()
  const [barPx, setBarPx] = useState(48)
  const lanesRef = useRef<HTMLDivElement>(null)
  const drag = useRef<DragState | null>(null)
  const rulerDrag = useRef<{ bar: number; moved: boolean } | null>(null)

  const stepPx = barPx / BAR
  const end = songEnd({ arrangement })
  const bars = clamp(Math.ceil(end / BAR) + 8, 32, MAX_BARS)
  const width = bars * barPx
  const indexOf = new Map(patterns.map((p, i) => [p.id, i]))
  const loop = arrangement.loop

  const clips = () => store.getState().song.arrangement.clips
  const locate = (e: { clientX: number; clientY: number }) => {
    const r = lanesRef.current!.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    return { x, step: clamp(x / stepPx, 0, LIMITS.maxSongSteps - 1), lane: clamp(Math.floor(y / LANE_H), 0, LIMITS.lanes - 1) }
  }
  const hit = (step: number, lane: number): { clip: Clip; edge: boolean } | null => {
    const list = clips()
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i]
      if (c.lane === lane && step >= c.start && step < c.start + c.length) {
        return { clip: c, edge: (c.start + c.length - step) * stepPx <= EDGE_PX }
      }
    }
    return null
  }
  const snapUnit = (e: { shiftKey: boolean }) => (e.shiftKey ? 4 : BAR)

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 2) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const { step, lane } = locate(e)
    const h = hit(step, lane)
    const base = { startX: e.clientX, startY: e.clientY, moved: false, grab: 0 }
    if (e.button === 2) {
      drag.current = { ...base, mode: 'erase', clipId: '' }
      if (h) store.removeClip(h.clip.id)
      return
    }
    if (h) {
      drag.current = { ...base, mode: h.edge ? 'resize' : 'move', clipId: h.clip.id, grab: step - h.clip.start }
      return
    }
    const unit = snapUnit(e)
    const id = store.addClip(currentId, lane, Math.floor(step / unit) * unit)
    if (id) drag.current = { ...base, mode: 'create', clipId: id }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const { step, lane } = locate(e)
    if (!d) {
      const h = hit(step, lane)
      e.currentTarget.style.cursor = h ? (h.edge ? 'ew-resize' : 'grab') : 'copy'
      return
    }
    if (Math.abs(e.clientX - d.startX) > 3 || Math.abs(e.clientY - d.startY) > 3) d.moved = true
    if (!d.moved) return
    if (d.mode === 'erase') {
      const h = hit(step, lane)
      if (h) store.removeClip(h.clip.id)
      return
    }
    const clip = clips().find((c) => c.id === d.clipId)
    if (!clip) return
    const unit = snapUnit(e)
    if (d.mode === 'move') {
      const start = clamp(Math.round((step - d.grab) / unit) * unit, 0, LIMITS.maxSongSteps - clip.length)
      if (start !== clip.start || lane !== clip.lane) store.updateClip(clip.id, { start, lane })
    } else {
      const endStep = Math.max(clip.start + unit, Math.round(step / unit) * unit)
      const length = clamp(endStep - clip.start, 1, LIMITS.maxSongSteps - clip.start)
      if (length !== clip.length) store.updateClip(clip.id, { length })
    }
  }

  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved) return
    const clip = clips().find((c) => c.id === d.clipId)
    if (clip && (d.mode === 'move' || d.mode === 'resize')) store.selectPattern(clip.pattern)
  }

  const rulerBar = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return clamp(Math.floor((e.clientX - r.left) / barPx), 0, bars - 1)
  }

  return (
    <div className="arrangement">
      <div className="arr-palette">
        <div className="syn-title">Patterns</div>
        {patterns.map((p, i) => (
          <button
            key={p.id}
            className={`arr-pattern${p.id === currentId ? ' active' : ''}`}
            style={{ ['--pc' as string]: patternColor(i) }}
            onClick={() => store.selectPattern(p.id)}
            onDoubleClick={() => {
              store.selectPattern(p.id)
              onOpenPattern()
            }}
            title="Click: paint this pattern on the timeline · double-click: edit it"
          >
            <span className="arr-swatch" />
            {p.name}
            <span className="arr-len">{p.length / BAR} bar</span>
          </button>
        ))}
        <button className="btn small" onClick={() => store.addPattern()} disabled={patterns.length >= LIMITS.maxPatterns}>
          + New pattern
        </button>
        <div className="arr-zoom">
          <span className="rack-hint">Zoom</span>
          <button className="btn small" onClick={() => setBarPx((v) => Math.max(16, v / 1.5))}>
            −
          </button>
          <button className="btn small" onClick={() => setBarPx((v) => Math.min(160, v * 1.5))}>
            +
          </button>
        </div>
        <p className="arr-help">
          Click a lane to place the selected pattern. Drag to move, drag the right edge to repeat, right click to
          remove. Drag in the ruler to loop a part.
        </p>
      </div>

      <div className="arr-scroll">
        <div className="arr-inner" style={{ width }}>
          <div
            className="arr-ruler"
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              rulerDrag.current = { bar: rulerBar(e), moved: false }
            }}
            onPointerMove={(e) => {
              const d = rulerDrag.current
              if (!d) return
              const bar = rulerBar(e)
              if (bar !== d.bar) d.moved = true
              if (d.moved) store.setLoop({ start: Math.min(d.bar, bar) * BAR, end: (Math.max(d.bar, bar) + 1) * BAR })
            }}
            onPointerUp={() => {
              const d = rulerDrag.current
              rulerDrag.current = null
              if (d && !d.moved) store.setLoop(null)
            }}
            title="Drag to set the loop region, click to play the whole song"
          >
            {loop && (
              <div className="arr-loop" style={{ left: loop.start * stepPx, width: (loop.end - loop.start) * stepPx }} />
            )}
            {Array.from({ length: bars }, (_, b) => (
              <div key={b} className="arr-bar-num" style={{ left: b * barPx, width: barPx }}>
                {barPx >= 24 || b % 4 === 0 ? b + 1 : ''}
              </div>
            ))}
          </div>
          <div
            ref={lanesRef}
            className="arr-lanes"
            style={{ height: LIMITS.lanes * LANE_H, ['--bar' as string]: `${barPx}px`, ['--lane' as string]: `${LANE_H}px` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={(e) => {
              const { step, lane } = locate(e)
              const h = hit(step, lane)
              if (h) {
                store.selectPattern(h.clip.pattern)
                onOpenPattern()
              }
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            {loop && (
              <div className="arr-loop-shade" style={{ left: loop.start * stepPx, width: (loop.end - loop.start) * stepPx }} />
            )}
            {arrangement.clips.map((c) => {
              const idx = indexOf.get(c.pattern) ?? 0
              const pattern = patterns[idx]
              const repeats = pattern ? Math.ceil(c.length / pattern.length) : 1
              return (
                <div
                  key={c.id}
                  className={`arr-clip${c.pattern === currentId ? ' current' : ''}`}
                  style={{
                    left: c.start * stepPx,
                    top: c.lane * LANE_H + 2,
                    width: Math.max(4, c.length * stepPx - 1),
                    height: LANE_H - 4,
                    ['--pc' as string]: patternColor(idx),
                  }}
                >
                  {pattern &&
                    Array.from({ length: repeats - 1 }, (_, k) => (
                      <div key={k} className="arr-repeat" style={{ left: (k + 1) * pattern.length * stepPx }} />
                    ))}
                  <span>{pattern?.name}</span>
                </div>
              )
            })}
            {playMode === 'song' && songStep >= 0 && <div className="arr-playhead" style={{ left: songStep * stepPx }} />}
          </div>
        </div>
      </div>
    </div>
  )
}
