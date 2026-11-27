import { SWING_LIMITS, makeEffect, type Effect, type EffectType } from '../audio/mixTypes'
import { presetCopy, type SynthParams } from '../audio/synthParams'
import type { SongKey } from '../music/scale'
import type { PlayMode } from '../audio/transport'
import { applyDraft, type Draft } from '../helpers/draft'
import {
  createDefaultSong,
  emptySteps,
  makePad,
  makeTrack,
  newClipId,
  newPadId,
  newPatternId,
  newTrackId,
} from '../song/defaults'
import {
  LIMITS,
  type Clip,
  type MixerState,
  type Note,
  type Pad,
  type Pattern,
  type Song,
  type SynthTrack,
} from '../song/types'

export type SampleState = 'ok' | 'loading' | 'missing' | 'error' | 'empty'

export interface SampleStatus {
  state: SampleState
  message?: string
}

export interface AppState {
  song: Song
  /** Load state of each pad's sample, keyed by pad id. */
  samples: Record<string, SampleStatus>
  /** Pattern open in the drum rack / piano roll (and looped in Pattern mode). Not saved. */
  currentPatternId: string
  playMode: PlayMode
  /** A helper's proposal, shown next to the author's notes. Not saved. */
  draft: Draft | null
  /** Play the pattern as if the draft were accepted. */
  draftPreview: boolean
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
    this.state = {
      song,
      samples: {},
      currentPatternId: song.patterns[0].id,
      playMode: 'pattern',
      draft: null,
      draftPreview: false,
    }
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
    this.set({ ...this.state, song, samples: {}, currentPatternId: song.patterns[0].id, draft: null })
  }

  // ---------- helper drafts ----------

  setDraft(draft: Draft | null): void {
    this.set({ ...this.state, draft })
  }

  setDraftPreview(on: boolean): void {
    this.set({ ...this.state, draftPreview: on })
  }

  /** Accept the whole draft into its pattern. */
  acceptDraft(): void {
    const d = this.state.draft
    if (!d) return
    this.set({
      ...this.state,
      song: { ...this.state.song, patterns: this.state.song.patterns.map((p) => (p.id === d.patternId ? applyDraft(p, d) : p)) },
      draft: null,
    })
  }

  /** The pattern with the draft applied, for "listen with draft". */
  previewPattern(pattern: Pattern): Pattern {
    const d = this.state.draft
    return d && this.state.draftPreview && d.patternId === pattern.id ? applyDraft(pattern, d) : pattern
  }

  /** The pattern being edited. */
  currentPattern(): Pattern {
    const s = this.state
    return s.song.patterns.find((p) => p.id === s.currentPatternId) ?? s.song.patterns[0]
  }

  selectPattern(id: string): void {
    if (this.state.song.patterns.some((p) => p.id === id)) this.set({ ...this.state, currentPatternId: id })
  }

  setPlayMode(playMode: PlayMode): void {
    this.set({ ...this.state, playMode })
  }

  // ---------- patterns ----------

  /** New empty pattern (same length as the current one), selected for editing. */
  addPattern(): string | null {
    const song = this.state.song
    if (song.patterns.length >= LIMITS.maxPatterns) return null
    const id = newPatternId(song)
    const length = this.currentPattern().length
    const pattern: Pattern = {
      id,
      name: `Pattern ${song.patterns.length + 1}`,
      length,
      steps: Object.fromEntries(song.pads.map((p) => [p.id, emptySteps(length)])),
      notes: Object.fromEntries(song.tracks.map((t) => [t.id, []])),
    }
    this.set({ ...this.state, song: { ...song, patterns: [...song.patterns, pattern] }, currentPatternId: id })
    return id
  }

  /** Copy of the current pattern, selected for editing (the usual way to make a variation). */
  duplicatePattern(): string | null {
    const song = this.state.song
    if (song.patterns.length >= LIMITS.maxPatterns) return null
    const src = this.currentPattern()
    const id = newPatternId(song)
    const copy: Pattern = { ...structuredClone(src), id, name: `${src.name} copy` }
    const index = song.patterns.indexOf(src) + 1
    const patterns = [...song.patterns.slice(0, index), copy, ...song.patterns.slice(index)]
    this.set({ ...this.state, song: { ...song, patterns }, currentPatternId: id })
    return id
  }

  renamePattern(id: string, name: string): void {
    this.setSong((s) => ({ ...s, patterns: s.patterns.map((p) => (p.id === id ? { ...p, name } : p)) }))
  }

  /** Delete a pattern and its clips; the last pattern cannot be deleted. */
  removePattern(id: string): void {
    const song = this.state.song
    if (song.patterns.length <= 1) return
    const patterns = song.patterns.filter((p) => p.id !== id)
    const clips = song.arrangement.clips.filter((c) => c.pattern !== id)
    this.set({
      ...this.state,
      song: { ...song, patterns, arrangement: { ...song.arrangement, clips } },
      currentPatternId: this.state.currentPatternId === id ? patterns[0].id : this.state.currentPatternId,
    })
  }

  // ---------- timeline ----------

  private setClips(fn: (clips: Clip[]) => Clip[]): void {
    this.setSong((s) => ({ ...s, arrangement: { ...s.arrangement, clips: fn(s.arrangement.clips) } }))
  }

  /** Place a clip of a pattern; returns its id. */
  addClip(pattern: string, lane: number, start: number, length?: number): string | null {
    const song = this.state.song
    const p = song.patterns.find((x) => x.id === pattern)
    if (!p || song.arrangement.clips.length >= LIMITS.maxClips) return null
    const id = newClipId(song)
    const s0 = Math.max(0, Math.min(LIMITS.maxSongSteps - 1, Math.round(start)))
    const len = Math.max(1, Math.min(LIMITS.maxSongSteps - s0, Math.round(length ?? p.length)))
    const clip: Clip = { id, pattern, lane: Math.max(0, Math.min(LIMITS.lanes - 1, lane)), start: s0, length: len }
    this.setClips((clips) => [...clips, clip])
    return id
  }

  updateClip(id: string, patch: Partial<Omit<Clip, 'id'>>): void {
    this.setClips((clips) => clips.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }

  removeClip(id: string): void {
    this.setClips((clips) => clips.filter((c) => c.id !== id))
  }

  /** Loop region for Song mode, in steps; null = whole song. */
  setLoop(loop: { start: number; end: number } | null): void {
    const value = loop && loop.end > loop.start ? { start: loop.start, end: loop.end } : null
    this.setSong((s) => ({ ...s, arrangement: { ...s.arrangement, loop: value } }))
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
    const pattern = this.currentPattern()
    const row = pattern.steps[padId] ?? emptySteps(pattern.length)
    if (row[step] === velocity) return
    const nextRow = row.slice()
    nextRow[step] = velocity
    this.setPattern((p) => ({ ...p, steps: { ...p.steps, [padId]: nextRow } }))
  }

  /** Update the pattern being edited. */
  private setPattern(fn: (p: Pattern) => Pattern): void {
    const id = this.currentPattern().id
    this.setSong((s) => ({ ...s, patterns: s.patterns.map((p) => (p.id === id ? fn(p) : p)) }))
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
    // A draft made for the old length no longer fits.
    const d = this.state.draft
    if (d && d.patternId === this.currentPattern().id) this.setDraft(null)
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
