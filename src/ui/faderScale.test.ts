import { describe, expect, it } from 'vitest'
import { dbToPos, posToDb } from './faderScale'

describe('fader taper', () => {
  it('maps the ends and the knee, and inverts exactly', () => {
    expect(dbToPos(-60)).toBe(0)
    expect(dbToPos(6)).toBe(1)
    expect(dbToPos(-24)).toBeCloseTo(0.25)
    for (const db of [-60, -40, -24, -12, -3, 0, 6]) expect(posToDb(dbToPos(db))).toBeCloseTo(db)
  })
})
