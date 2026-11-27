import { SWING_LIMITS, makeEffect, type Effect, type EffectType } from '../audio/mixTypes'
import { presetCopy, type SynthParams } from '../audio/synthParams'
import type { SongKey } from '../music/scale'
import { createDefaultSong, emptySteps, makePad, makeTrack, newPadId, newTrackId } from '../song/defaults'
import { LIMITS, type MixerState, type Note, type Pad, type Pattern, type Song, type SynthTrack } from '../song/types'

export type SampleState = 'ok' | 'loading' | 'missing' | 'error' | 'empty'

export interface SampleStatus {
  state: SampleState
  message?: string
}

export interface AppState {
  song: Song
  /** Load state of each pad's sample, keyed by pad id. */
  samples: Record<string, SampleStatus>
}

type Listener = () => void

/**
 * Tiny immutable store used through useSyncExternalStore. The audio
 * transport reads `getState().song` directly at schedule time, outside React.
 */
export class Store {
  private state: AppState
  private readonly listeners = new Set<Listener>()

  constructor(song: Song = createDefaultSong()) {
    this.state = { song, samples: {} }
  }

  getState = (): AppState => this.state

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(next: AppState): void {
    this.state = next
    for (const fn of this.listeners) fn()
  }

  private setSong(fn: (song: Song) => Song): void {
    this.set({ ...this.state, song: fn(this.state.song) })
  }

  replaceSong(song: Song): void {
    this.set({ ...this.state, song, samples: {} })
  }

  setBpm(bpm: number): void {
    const v = Math.min(LIMITS.bpm.max, Math.max(LIMITS.bpm.min, Math.round(bpm * 100) / 100))
    this.setSong((s) => ({ ...s, bpm: v }))
  }

  setSwing(swing: number): void {
    const v = Math.round(Math.min(SWING_LIMITS.max, Math.max(SWING_LIMITS.min, swing)) * 10) / 10
    this.setSong((s) => ({ ...s, swing: v }))
  }

  // ---------- mixer ----------

  updateMixer(fn: (m: MixerState) => MixerState): void {
    this.setSong((s) => ({ ...s, mixer: fn(s.mixer) }))
  }

  setMasterVolume(db: number): void {
    this.updateMixer((m) => ({ ...m, master: { ...m.master, volume: db } }))
  }

  /** Effects of a channel: 'drums', 'master' or a synth track id. */
  getFx(target: string): Effect[] {
    const s = this.state.song
    if (target === 'drums') return s.mixer.drums.fx
    if (target === 'master') return s.mixer.master.fx
    return s.tracks.find((t) => t.id === target)?.fx ?? []
  }

  setFx(target: string, fx: Effect[]): void {
    if (target === 'drums') this.updateMixer((m) => ({ ...m, drums: { ...m.drums, fx } }))
    else if (target === 'master') this.updateMixer((m) => ({ ...m, master: { ...m.master, fx } }))
    else this.updateTrack(target, { fx })
  }

  /** Append an effect to a channel, returns its id (max 8 per channel). */
  addFx(target: string, type: EffectType): string | null {
    const list = this.getFx(target)
    if (list.length >= 8) return null
    const used = new Set(list.map((f) => f.id))
    let i = 1
    while (used.has(`fx${i}`)) i++
    const fx = makeEffect(type, `fx${i}`)
    this.setFx(target, [...list, fx])
    return fx.id
  }

  updateFx(target: string, id: string, patch: Partial<Effect>): void {
    this.setFx(
      target,
      this.getFx(target).map((f) => (f.id === id ? ({ ...f, ...patch } as Effect) : f)),
    )
  }

  removeFx(target: string, id: string): void {
    this.setFx(
      target,
      this.getFx(target).filter((f) => f.id !== id),
    )
  }

  /** Move an effect one slot earlier (-1) or later (+1) in the chain. */
  moveFx(target: string, id: string, dir: -1 | 1): void {
    const list = this.getFx(target).slice()
    const i = list.findIndex((f) => f.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    this.setFx(target, list)
  }

  updatePad(id: string, patch: Partial<Omit<Pad, 'id'>>): void {
    this.setSong((s) => ({ ...s, pads: s.pads.map((p) => (p.id === id ? { ...p, ...patch } : p)) }))
  }

  /** Set the velocity of one step (0 removes the hit). */
  setStep(padId: string, step: number, velocity: number): void {
    const pattern = this.state.song.patterns[0]
    const row = pattern.steps[padId] ?? emptySteps(pattern.length)
    if (row[step] === velocity) return
    const nextRow = row.slice()
    nextRow[step] = velocity
    this.setPattern((p) => ({ ...p, steps: { ...p.steps, [padId]: nextRow } }))
  }

  /** Update the current (first) pattern. */
  private setPattern(fn: (p: Pattern) => Pattern): void {
    this.setSong((s) => {
      const [pattern, ...rest] = s.patterns
      return { ...s, patterns: [fn(pattern), ...rest] }
    })
  }

  /** Remove all drum hits (synth notes stay). */
  clearDrums(): void {
    const pads = this.state.song.pads
    this.setPattern((p) => ({ ...p, steps: Object.fromEntries(pads.map((pad) => [pad.id, emptySteps(p.length)])) }))
  }

  /** Replace the notes of a synth track in the current pattern. */
  setNotes(trackId: string, notes: Note[]): void {
    this.setPattern((p) => ({ ...p, notes: { ...p.notes, [trackId]: notes } }))
  }

  setKey(key: Partial<SongKey>): void {
    this.setSong((s) => ({ ...s, key: { ...s.key, ...key } }))
  }

  /**
   * Change the pattern length. Growing repeats the existing content
   * (a one-bar loop becomes two identical bars); shrinking cuts the end.
   */
  setPatternLength(length: number): void {
    const len = Math.round(Math.min(LIMITS.maxPatternLength, Math.max(1, length)))
    this.setPattern((p) => {
      if (p.length === len) return p
      const steps = Object.fromEntries(
        Object.entries(p.steps).map(([id, row]) => [id, Array.from({ length: len }, (_, i) => row[i % p.length] ?? 0)]),
      )
      const notes = Object.fromEntries(
        Object.entries(p.notes).map(([id, list]) => {
          const out: Note[] = []
          for (let offset = 0; offset < len; offset += p.length) {
            for (const n of list) {
              const start = n.start + offset
              if (start < len) out.push({ ...n, start, length: Math.min(n.length, len - start) })
            }
          }
          return [id, out]
        }),
      )
      return { ...p, length: len, steps, notes }
    })
  }

  // ---------- synth tracks ----------

  /** Adds a synth track with a preset, returns its id (or null when full). */
  addTrack(presetName = 'Init'): string | null {
    const song = this.state.song
    if (song.tracks.length >= LIMITS.maxTracks) return null
    const id = newTrackId(song)
    const track = makeTrack(id, presetName === 'Init' ? `Synth ${song.tracks.length + 1}` : presetName, presetName)
    this.setSong((s) => ({
      ...s,
      tracks: [...s.tracks, track],
      patterns: s.patterns.map((pt) => ({ ...pt, notes: { ...pt.notes, [id]: [] } })),
    }))
    return id
  }

  removeTrack(id: string): void {
    this.setSong((s) => ({
      ...s,
      tracks: s.tracks.filter((t) => t.id !== id),
      patterns: s.patterns.map((pt) => {
        const notes = { ...pt.notes }
        delete notes[id]
        return { ...pt, notes }
      }),
    }))
  }

  updateTrack(id: string, patch: Partial<Omit<SynthTrack, 'id'>>): void {
    this.setSong((s) => ({ ...s, tracks: s.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
  }

  setSynth(id: string, synth: SynthParams): void {
    this.updateTrack(id, { synth })
  }

  applyPreset(id: string, presetName: string): void {
    this.updateTrack(id, { synth: presetCopy(presetName) })
  }

  /** Adds an empty pad, returns its id (or null when the rack is full). */
  addPad(): string | null {
    const song = this.state.song
    if (song.pads.length >= LIMITS.maxPads) return null
    const id = newPadId(song)
    const pad = makePad(id, `Pad ${song.pads.length + 1}`, null)
    this.set({
      ...this.state,
      song: {
        ...song,
        pads: [...song.pads, pad],
        patterns: song.patterns.map((pt) => ({ ...pt, steps: { ...pt.steps, [id]: emptySteps(pt.length) } })),
      },
      samples: { ...this.state.samples, [id]: { state: 'empty' } },
    })
    return id
  }

  removePad(id: string): void {
    const song = this.state.song
    const samples = { ...this.state.samples }
    delete samples[id]
    this.set({
      ...this.state,
      song: {
        ...song,
        pads: song.pads.filter((p) => p.id !== id),
        mixer: song.mixer.sidechainSource === id ? { ...song.mixer, sidechainSource: null } : song.mixer,
        patterns: song.patterns.map((pt) => {
          const steps = { ...pt.steps }
          delete steps[id]
          return { ...pt, steps }
        }),
      },
      samples,
    })
  }

  setSampleStatus(id: string, status: SampleStatus): void {
    this.set({ ...this.state, samples: { ...this.state.samples, [id]: status } })
  }
}
