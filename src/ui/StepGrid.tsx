import { useRef } from 'react'
import { store } from '../state/app'
import { cellDiff } from '../helpers/draft'
import { DEFAULT_VELOCITY, type Pad, type Pattern } from '../song/types'
import { usePlayhead } from './hooks'

interface StepGridProps {
  pads: Pad[]
  pattern: Pattern
  /** Helper draft rows for this pattern (shown as outlines). */
  draft?: Record<string, number[]>
}

type DragMode = 'paint' | 'erase' | 'pending' | 'velocity'

interface DragState {
  mode: DragMode
  padId: string
  /** Step where the gesture started. */
  origin: number
  /** Last step touched, to fill gaps when the mouse moves fast. */
  last: number
  startY: number
  startVelocity: number
}

/** Vertical pixels for the full velocity range. */
const VELOCITY_PIXELS = 120
const DRAG_THRESHOLD = 4

function cellAt(x: number, y: number): { padId: string; step: number } | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-step]')
  if (!el) return null
  return { padId: el.dataset.pad!, step: Number(el.dataset.step) }
}

/**
 * Step sequencer grid, one row per pad.
 * - click empty step: add a hit; drag sideways: add several in a row
 * - click a hit: remove it; drag sideways from a hit: remove several
 * - drag a hit up/down: change its velocity
 * - right click / right drag: remove
 */
export function StepGrid({ pads, pattern, draft }: StepGridProps) {
  const playhead = usePlayhead()
  const drag = useRef<DragState | null>(null)

  const velocityOf = (padId: string, step: number) => pattern.steps[padId]?.[step] ?? 0

  /** Apply the current paint/erase mode to every step between `from` and `to`. */
  const applyRange = (d: DragState, from: number, to: number) => {
    const [a, b] = from < to ? [from, to] : [to, from]
    for (let s = a; s <= b; s++) store.setStep(d.padId, s, d.mode === 'paint' ? DEFAULT_VELOCITY : 0)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const cell = cellAt(e.clientX, e.clientY)
    if (!cell || (e.button !== 0 && e.button !== 2)) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const v = velocityOf(cell.padId, cell.step)
    const base = { padId: cell.padId, origin: cell.step, last: cell.step, startY: e.clientY, startVelocity: v }
    if (e.button === 2) {
      drag.current = { ...base, mode: 'erase' }
      store.setStep(cell.padId, cell.step, 0)
    } else if (v === 0) {
      drag.current = { ...base, mode: 'paint' }
      // Clicking a draft outline takes that hit with the draft's velocity.
      const ghost = draft?.[cell.padId]?.[cell.step] ?? 0
      store.setStep(cell.padId, cell.step, ghost > 0 ? ghost : DEFAULT_VELOCITY)
    } else {
      // Undecided until the mouse moves: up/down = velocity, sideways = erase, no move = remove.
      drag.current = { ...base, mode: 'pending' }
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const cell = cellAt(e.clientX, e.clientY)
    // Painting stays in the row where the gesture started.
    const step = cell ? cell.step : d.last

    if (d.mode === 'pending') {
      if (step !== d.origin) {
        d.mode = 'erase'
        applyRange(d, d.origin, step)
        d.last = step
      } else if (Math.abs(e.clientY - d.startY) > DRAG_THRESHOLD) {
        d.mode = 'velocity'
      }
    }
    if (d.mode === 'velocity') {
      const v = d.startVelocity + (d.startY - e.clientY) / VELOCITY_PIXELS
      store.setStep(d.padId, d.origin, Math.round(Math.min(1, Math.max(0.05, v)) * 100) / 100)
      return
    }
    if ((d.mode === 'paint' || d.mode === 'erase') && step !== d.last) {
      applyRange(d, d.last, step)
      d.last = step
    }
  }

  const onPointerUp = () => {
    const d = drag.current
    if (d?.mode === 'pending') store.setStep(d.padId, d.origin, 0)
    drag.current = null
  }

  return (
    <div
      className="step-grid"
      style={{ ['--steps' as string]: pattern.length }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="step-row step-header">
        {Array.from({ length: pattern.length }, (_, i) => (
          <div
            key={i}
            className={`step-num${i % 4 === 0 ? ' beat' : ''}${i % 16 === 0 ? ' bar' : ''}${i === playhead ? ' now' : ''}`}
          >
            {i % 16 === 0 ? `${i / 16 + 1}` : i % 4 === 0 ? `.${(i % 16) / 4 + 1}` : '·'}
          </div>
        ))}
      </div>
      {pads.map((pad) => {
        const row = pattern.steps[pad.id] ?? []
        return (
          <div key={pad.id} className="step-row" data-row={pad.id}>
            {Array.from({ length: pattern.length }, (_, i) => {
              const v = row[i] ?? 0
              const group = Math.floor(i / 4) % 2 === 0 ? 'even' : 'odd'
              const proposed = draft?.[pad.id]?.[i]
              const diff = proposed === undefined ? null : cellDiff(v, proposed)
              return (
                <div
                  key={i}
                  data-pad={pad.id}
                  data-step={i}
                  className={`step ${group}${v > 0 ? ' on' : ''}${i === playhead ? ' now' : ''}${diff ? ` ghost-${diff}` : ''}`}
                  title={
                    diff === 'add'
                      ? `Draft: ${Math.round(proposed! * 100)}% — click to take it`
                      : diff === 'remove'
                        ? 'The draft would remove this hit'
                        : v > 0
                          ? `Velocity ${Math.round(v * 100)}%`
                          : undefined
                  }
                >
                  {v > 0 && <div className="step-fill" style={{ height: `${Math.round(v * 100)}%` }} />}
                  {diff === 'add' && <div className="ghost-fill" style={{ height: `${Math.round(proposed! * 100)}%` }} />}
                  {diff === 'change' && <div className="ghost-line" style={{ bottom: `${Math.round(proposed! * 100)}%` }} />}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
