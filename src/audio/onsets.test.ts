import { describe, expect, it } from 'vitest'
import { detectOnsets, equalSlices, estimateBars, regionsFrom, snapToQuiet } from './onsets'

const SR = 44100

/** Quiet noise with decaying noise bursts ("hits") at the given times. */
function fakeBreak(seconds: number, hits: { t: number; level: number }[]): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR))
  let s = 7
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return (s / 4294967296) * 2 - 1
  }
  for (let i = 0; i < out.length; i++) out[i] = rand() * 0.002
  for (const h of hits) {
    const at = Math.round(h.t * SR)
    for (let i = 0; i < SR * 0.15 && at + i < out.length; i++) out[at + i] += rand() * h.level * Math.exp(-i / (SR * 0.03))
  }
  return out
}

describe('onset detection', () => {
  const hits = [0, 0.25, 0.5, 0.625, 0.75, 1.0, 1.375].map((t, i) => ({ t, level: i % 2 ? 0.4 : 0.9 }))
  const data = fakeBreak(1.6, hits)

  it('finds every hit, starting the slice up to 12 ms early and never late', () => {
    const found = detectOnsets(data, SR, { sensitivity: 0.6 })
    expect(found).toHaveLength(hits.length)
    hits.forEach((h, i) => {
      expect(found[i]).toBeLessThanOrEqual(h.t + 0.001)
      expect(found[i]).toBeGreaterThan(h.t - 0.012)
    })
  })

  it('keeps only strong hits at low sensitivity and respects maxSlices', () => {
    const strong = detectOnsets(data, SR, { sensitivity: 0 })
    expect(strong.length).toBeLessThan(hits.length)
    expect(strong[0]).toBe(0)
    expect(detectOnsets(data, SR, { sensitivity: 1, maxSlices: 3 })).toHaveLength(3)
  })

  it('returns a single slice for silence', () => {
    expect(detectOnsets(new Float32Array(SR), SR)).toEqual([0])
  })
})

describe('slice helpers', () => {
  it('splits into equal slices and regions', () => {
    expect(equalSlices(2, 4)).toEqual([0, 0.5, 1, 1.5])
    expect(regionsFrom([0.5, 0, 1.5, 0.5], 2)).toEqual([
      { start: 0, end: 0.5 },
      { start: 0.5, end: 1.5 },
      { start: 1.5, end: 2 },
    ])
    expect(regionsFrom([0.5], 1)[0]).toEqual({ start: 0, end: 0.5 })
  })

  it('snaps a slice point back to the quietest sample just before it', () => {
    const d = new Float32Array(1000).fill(0.5)
    d[990] = 0
    expect(snapToQuiet(d, 100000, 0.00995)).toBeCloseTo(0.0099)
    expect(snapToQuiet(d, 100000, 0)).toBe(0)
  })

  it('estimates bars and the loop tempo', () => {
    // 2 bars at 125 BPM = 3.84 s
    expect(estimateBars(3.84, 120)).toEqual({ bars: 2, loopBpm: 125 })
    expect(estimateBars(1.9, 128).bars).toBe(1)
    expect(estimateBars(7.5, 128).bars).toBe(4)
  })
})
