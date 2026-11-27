import { createDefaultSong, emptySteps, makePad, newPadId } from '../song/defaults'
import { LIMITS, type Pad, type Song } from '../song/types'

export type SampleState = 'ok' | 'loading' | 'missing' | 'error' | 'empty'

export interface SampleStatus {
  state: SampleState
  message?: string
}

export interface AppState {
  song: Song
  /** Load state of each pad's sample, keyed by pad id. */
  samples: Record<string, SampleStatus>
  masterVolume: number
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
    this.state = { song, samples: {}, masterVolume: -3 }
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

  setMasterVolume(db: number): void {
    this.set({ ...this.state, masterVolume: db })
  }

  updatePad(id: string, patch: Partial<Omit<Pad, 'id'>>): void {
    this.setSong((s) => ({ ...s, pads: s.pads.map((p) => (p.id === id ? { ...p, ...patch } : p)) }))
  }

  /** Set the velocity of one step (0 removes the hit). */
  setStep(padId: string, step: number, velocity: number): void {
    this.setSong((s) => {
      const [pattern, ...rest] = s.patterns
      const row = pattern.steps[padId] ?? emptySteps(pattern.length)
      if (row[step] === velocity) return s
      const nextRow = row.slice()
      nextRow[step] = velocity
      return { ...s, patterns: [{ ...pattern, steps: { ...pattern.steps, [padId]: nextRow } }, ...rest] }
    })
  }

  clearPattern(): void {
    this.setSong((s) => {
      const [pattern, ...rest] = s.patterns
      const steps = Object.fromEntries(s.pads.map((p) => [p.id, emptySteps(pattern.length)]))
      return { ...s, patterns: [{ ...pattern, steps }, ...rest] }
    })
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
