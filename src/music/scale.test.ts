import { describe, expect, it } from 'vitest'
import { inScale, isRoot, midiToFreq, noteName, snapToScale, type SongKey } from './scale'

const aMinor: SongKey = { root: 'A', scale: 'minor' }
const cMajor: SongKey = { root: 'C', scale: 'major' }

describe('scale', () => {
  it('names notes with C4 = 60', () => {
    expect(noteName(60)).toBe('C4')
    expect(noteName(33)).toBe('A1')
    expect(noteName(70)).toBe('A#4')
  })

  it('knows which pitches are in the key', () => {
    // A minor = A B C D E F G
    expect([57, 59, 60, 62, 64, 65, 67].every((p) => inScale(p, aMinor))).toBe(true)
    expect([58, 61, 63, 66, 68].some((p) => inScale(p, aMinor))).toBe(false)
    expect(isRoot(45, aMinor)).toBe(true)
    expect(isRoot(48, aMinor)).toBe(false)
  })

  it('snaps to the nearest pitch of the key, ties going down', () => {
    expect(snapToScale(61, cMajor)).toBe(60) // C# -> C (tie C / D goes down)
    expect(snapToScale(66, cMajor)).toBe(65) // F# -> F
    expect(snapToScale(64, cMajor)).toBe(64)
    // A minor pentatonic = A C D E G: B (71) is 1 from C (72), 2 from A (69)
    expect(snapToScale(71, { root: 'A', scale: 'minorPentatonic' })).toBe(72)
  })

  it('converts pitch to frequency', () => {
    expect(midiToFreq(69)).toBeCloseTo(440)
    expect(midiToFreq(57)).toBeCloseTo(220)
  })
})
