import { describe, expect, it } from 'vitest'
import { distortionCurve } from './effects'
import { makeEffect, sanitizeEffects, sanitizeSidechain, swingOffset } from './mixTypes'

describe('mixer data', () => {
  it('maps MPC swing percent to a step offset', () => {
    expect(swingOffset(50)).toBe(0)
    expect(swingOffset(75)).toBeCloseTo(0.5)
    expect(swingOffset(66.67)).toBeCloseTo(1 / 3, 2)
  })

  it('drops unknown effects, fixes ids and clamps values', () => {
    const fx = sanitizeEffects([
      { type: 'eq', id: 'a', low: 99 },
      { type: 'phaser', id: 'b' },
      { type: 'compressor', id: 'a', ratio: 0 },
      { type: 'filter', mode: 'notch' },
    ])
    expect(fx.map((f) => f.type)).toEqual(['eq', 'compressor', 'filter'])
    expect(new Set(fx.map((f) => f.id)).size).toBe(3)
    expect(fx[0].type === 'eq' && fx[0].low).toBe(15)
    expect(fx[1].type === 'compressor' && fx[1].ratio).toBe(1)
    expect(fx[2].type === 'filter' && fx[2].mode).toBe('lowpass')
    expect(sanitizeEffects('nope')).toEqual([])
  })

  it('new effects start switched on with neutral-ish settings', () => {
    const eq = makeEffect('eq', 'fx1')
    expect(eq).toMatchObject({ id: 'fx1', on: true, low: 0, mid: 0, high: 0 })
    expect(sanitizeSidechain({ amount: 2, release: 0 })).toEqual({ amount: 1, release: 0.03 })
  })

  it('distortion curve is odd-symmetric and keeps full scale', () => {
    const c = distortionCurve(0.5, 101)
    expect(c[0]).toBeCloseTo(-1)
    expect(c[100]).toBeCloseTo(1)
    expect(c[50]).toBeCloseTo(0)
    expect(c[75]).toBeCloseTo(-c[25])
    // Driven harder = more saturated at the same input.
    expect(distortionCurve(1, 101)[60]).toBeGreaterThan(distortionCurve(0.1, 101)[60])
  })
})
