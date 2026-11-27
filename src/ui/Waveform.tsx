import { useLayoutEffect, useRef, useState } from 'react'

interface WaveformProps {
  buffer: AudioBuffer
  /** Slice start times, seconds (first is 0). */
  markers: number[]
  onMarkers: (markers: number[]) => void
  /** Click inside slice `index` (to listen to it). */
  onSlice: (index: number) => void
}

const HEIGHT = 170
const GRAB_PX = 7

/**
 * Waveform with slice markers, all mouse:
 * drag a marker to move it, double-click to add one, right-click a marker to
 * remove it, click a slice to hear it.
 */
export function Waveform({ buffer, markers, onMarkers, onSlice }: WaveformProps) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(800)
  const drag = useRef<{ index: number; moved: boolean } | null>(null)
  const duration = buffer.duration
  const pxPerSec = width / duration

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(Math.max(100, el.clientWidth)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Draw min/max per pixel column.
  useLayoutEffect(() => {
    const c = canvas.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(width * dpr)
    c.height = Math.round(HEIGHT * dpr)
    const g = c.getContext('2d')!
    g.scale(dpr, dpr)
    g.clearRect(0, 0, width, HEIGHT)
    const data = buffer.getChannelData(0)
    const data2 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : data
    const per = data.length / width
    const mid = HEIGHT / 2
    g.fillStyle = '#ff9d3c'
    for (let x = 0; x < width; x++) {
      let lo = 1
      let hi = -1
      const from = Math.floor(x * per)
      const to = Math.min(data.length, Math.floor((x + 1) * per))
      for (let i = from; i < to; i++) {
        const v = (data[i] + data2[i]) / 2
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
      if (hi < lo) continue
      g.fillRect(x, mid - hi * mid * 0.95, 1, Math.max(1, (hi - lo) * mid * 0.95))
    }
  }, [buffer, width])

  const xOf = (e: { clientX: number }) => e.clientX - wrap.current!.getBoundingClientRect().left
  const markerNear = (x: number) => {
    let best = -1
    let dist = GRAB_PX
    markers.forEach((m, i) => {
      const d = Math.abs(m * pxPerSec - x)
      if (i > 0 && d <= dist) {
        best = i
        dist = d
      }
    })
    return best
  }
  const sliceAt = (x: number) => {
    const t = x / pxPerSec
    let idx = 0
    markers.forEach((m, i) => {
      if (m <= t) idx = i
    })
    return idx
  }

  return (
    <div
      ref={wrap}
      className="waveform"
      style={{ height: HEIGHT }}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.button !== 2) return
        e.preventDefault()
        const x = xOf(e)
        const near = markerNear(x)
        if (e.button === 2) {
          if (near > 0) onMarkers(markers.filter((_, i) => i !== near))
          return
        }
        if (near > 0) {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { index: near, moved: false }
        } else {
          onSlice(sliceAt(x))
        }
      }}
      onPointerMove={(e) => {
        const x = xOf(e)
        const d = drag.current
        if (!d) {
          e.currentTarget.style.cursor = markerNear(x) > 0 ? 'ew-resize' : 'pointer'
          return
        }
        d.moved = true
        // A marker stays between its neighbours.
        const lo = (markers[d.index - 1] ?? 0) + 0.005
        const hi = (markers[d.index + 1] ?? duration) - 0.005
        const t = Math.min(hi, Math.max(lo, x / pxPerSec))
        const next = markers.slice()
        next[d.index] = t
        onMarkers(next)
      }}
      onPointerUp={() => {
        drag.current = null
      }}
      onDoubleClick={(e) => {
        const t = xOf(e) / pxPerSec
        if (markerNear(xOf(e)) < 0 && t > 0.005 && t < duration - 0.005) onMarkers([...markers, t])
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas ref={canvas} style={{ width, height: HEIGHT }} />
      {markers.map((m, i) => {
        const end = markers[i + 1] ?? duration
        return (
          <div key={i}>
            <div
              className={`wf-slice${i % 2 ? ' odd' : ''}`}
              style={{ left: m * pxPerSec, width: (end - m) * pxPerSec }}
            >
              <span>{i + 1}</span>
            </div>
            {i > 0 && <div className="wf-marker" style={{ left: m * pxPerSec }} />}
          </div>
        )
      })}
    </div>
  )
}
