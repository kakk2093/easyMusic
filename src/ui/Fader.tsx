import { useEffect, useRef } from 'react'
import { dbToPos, posToDb } from './faderScale'
import { registerMeter } from './meters'

const MIN = -60

const fmt = (db: number) => (db <= MIN ? '-∞' : `${db > 0 ? '+' : ''}${db.toFixed(1)}`)

interface FaderProps {
  value: number
  onChange: (db: number) => void
  /** Meter channel id. */
  meter: string
  defaultValue?: number
  title?: string
}

const HEIGHT = 150

/** Vertical volume fader with a level meter. Drag (Shift = fine), wheel, double-click = 0 dB. */
export function Fader({ value, onChange, meter, defaultValue = 0, title }: FaderProps) {
  const meterRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; pos: number } | null>(null)
  const latest = useRef({ value, onChange })
  useEffect(() => {
    latest.current = { value, onChange }
  })

  useEffect(() => (meterRef.current ? registerMeter(meter, meterRef.current) : undefined), [meter])

  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const { value: v, onChange: cb } = latest.current
      cb(Math.round(posToDb(dbToPos(v) - Math.sign(e.deltaY) * (e.shiftKey ? 0.005 : 0.025)) * 10) / 10)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const pos = dbToPos(value)
  return (
    <div className="fader" title={`${title ?? 'Volume'}: ${fmt(value)} dB — drag, wheel, double-click = 0 dB`}>
      <div
        ref={trackRef}
        className="fader-track"
        style={{ height: HEIGHT }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { y: e.clientY, pos }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const k = e.shiftKey ? 0.15 : 1
          const p = Math.min(1, Math.max(0, d.pos + ((d.y - e.clientY) / HEIGHT) * k))
          drag.current = { y: e.clientY, pos: p }
          onChange(Math.round(posToDb(p) * 10) / 10)
        }}
        onPointerUp={() => {
          drag.current = null
        }}
        onDoubleClick={() => onChange(defaultValue)}
      >
        <div className="meter">
          <div ref={meterRef} className="meter-fill" />
        </div>
        <div className="fader-zero" style={{ bottom: `${dbToPos(0) * 100}%` }} />
        <div className="fader-cap" style={{ bottom: `calc(${pos * 100}% - 7px)` }} />
      </div>
      <div className="fader-value">{fmt(value)}</div>
    </div>
  )
}
