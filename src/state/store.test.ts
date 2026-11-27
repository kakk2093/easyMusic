import { describe, expect, it } from 'vitest'
import { Store } from './store'

describe('Store', () => {
  it('doubles a one-bar pattern when growing to two bars and cuts when shrinking', () => {
    const store = new Store()
    const before = store.getState().song.patterns[0]
    store.setPatternLength(32)
    const p = store.getState().song.patterns[0]
    expect(p.length).toBe(32)
    expect(p.steps.kick.slice(16)).toEqual(before.steps.kick)
    expect(p.notes.bass.map((n) => n.start)).toEqual([2, 6, 10, 14, 18, 22, 26, 30])
    store.setPatternLength(16)
    expect(store.getState().song.patterns[0].notes.bass).toEqual(before.notes.bass)
  })

  it('adds and removes synth tracks with their notes', () => {
    const store = new Store()
    const id = store.addTrack('Pad')!
    expect(store.getState().song.tracks.at(-1)?.name).toBe('Pad')
    expect(store.getState().song.patterns[0].notes[id]).toEqual([])
    store.removeTrack(id)
    expect(store.getState().song.tracks.some((t) => t.id === id)).toBe(false)
    expect(id in store.getState().song.patterns[0].notes).toBe(false)
  })
})
