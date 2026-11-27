import { useEffect, useRef } from 'react'

interface KnobProps {
  label: string
  value: number
  min: number
  max: number
  defaultValue: number
  onChange: (value: number) => void
  format: (value: number) => string
  /** Draw the arc from the centre (for pan / pitch). */
  bipolar?: boolean
  /** Logarithmic taper (for times / frequencies); `min` must be > 0. */
  log?: boolean
  /** Snap to multiples of this value. */
  step?: number
  title?: string
}

const SWEEP = 270
const DRAG_PIXELS = 160

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
}

function arc(cx: number, cy: number, r: number, from: number, to: number): string {
  if (Math.abs(to - from) < 0.01) return ''
  const [x1, y1] = polar(cx, cy, r, from)
  const [x2, y2] = polar(cx, cy, r, to)
  const large = Math.abs(to - from) > 180 ? 1 : 0
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/**
 * Mouse knob: drag up/down (Shift = fine), wheel, double-click resets.
 * Internally works on a normalized 0..1 position, so linear and log tapers behave the same.
 */
export function Knob({ label, value, min, max, defaultValue, onChange, format, bipolar, log, step, title }: KnobProps) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; norm: number } | null>(null)

  const toNorm = (v: number) => clamp01(log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min))
  const fromNorm = (n: number) => {
    let v = log ? min * (max / min) ** n : min + n * (max - min)
    if (step) v = Math.round(v / step) * step
    return Math.min(max, Math.max(min, v))
  }

  // Latest values for the native wheel listener.
  const latest = useRef({ norm: toNorm(value), fromNorm, onChange })
  useEffect(() => {
    latest.current = { norm: toNorm(value), fromNorm, onChange }
  })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    // Native listener: React's wheel handlers are passive and cannot stop page scroll.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const { norm, fromNorm: f, onChange: cb } = latest.current
      cb(f(clamp01(norm - Math.sign(e.deltaY) * (e.shiftKey ? 0.005 : 0.03))))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const norm = toNorm(value)
  const angle = -SWEEP / 2 + norm * SWEEP
  const zeroAngle = bipolar ? -SWEEP / 2 + toNorm(0) * SWEEP : -SWEEP / 2

  return (
    <div
      ref={ref}
      className="knob"
      title={`${title ?? label}: ${format(value)} — drag up/down, Shift = fine, double-click = reset`}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { y: e.clientY, norm }
      }}
      onPointerMove={(e) => {
        if (!drag.current) return
        // Accumulate the unsnapped position so small moves still add up with `step`.
        const k = e.shiftKey ? 0.1 : 1
        const n = clamp01(drag.current.norm + ((drag.current.y - e.clientY) / DRAG_PIXELS) * k)
        drag.current = { y: e.clientY, norm: n }
        onChange(fromNorm(n))
      }}
      onPointerUp={() => {
        drag.current = null
      }}
      onDoubleClick={() => onChange(defaultValue)}
    >
      <svg viewBox="0 0 32 32" className="knob-svg">
        <path d={arc(16, 16, 12, -SWEEP / 2, SWEEP / 2)} className="knob-track" />
        <path d={arc(16, 16, 12, Math.min(zeroAngle, angle), Math.max(zeroAngle, angle))} className="knob-value" />
        <line
          x1={polar(16, 16, 4, angle)[0]}
          y1={polar(16, 16, 4, angle)[1]}
          x2={polar(16, 16, 10, angle)[0]}
          y2={polar(16, 16, 10, angle)[1]}
          className="knob-pointer"
        />
      </svg>
      <span className="knob-label">{label}</span>
      <span className="knob-readout">{format(value)}</span>
    </div>
  )
}
