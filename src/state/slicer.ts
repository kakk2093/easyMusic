import { detectOnsets, equalSlices, estimateBars, mixDown, regionsFrom } from '../audio/onsets'
import type { AudioEngine } from '../audio/engine'
import { DEFAULT_VELOCITY, LIMITS } from '../song/types'
import type { SampleLibrary } from './samples'
import type { Store } from './store'

export interface SlicerSource {
  fileName: string
  bytes: ArrayBuffer
  buffer: AudioBuffer
}

export interface SlicerState {
  source: SlicerSource | null
  /** Slice start times, seconds, sorted; the first is always 0. */
  markers: number[]
  sensitivity: number
}

/**
 * Slicer: one loaded sample with slice markers. The author places / moves the
 * markers (auto-detect only suggests them), then sends the slices to pads.
 */
export class Slicer {
  private state: SlicerState = { source: null, markers: [0], sensitivity: 0.5 }
  private readonly listeners = new Set<() => void>()
  private readonly engine: AudioEngine
  private readonly store: Store
  private readonly samples: SampleLibrary

  constructor(engine: AudioEngine, store: Store, samples: SampleLibrary) {
    this.engine = engine
    this.store = store
    this.samples = samples
  }

  getState = (): SlicerState => this.state

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(patch: Partial<SlicerState>): void {
    this.state = { ...this.state, ...patch }
    for (const fn of this.listeners) fn()
  }

  get duration(): number {
    return this.state.source?.buffer.duration ?? 0
  }

  async load(fileName: string, bytes: ArrayBuffer): Promise<void> {
    const buffer = await this.engine.decode(bytes)
    this.set({ source: { fileName, bytes, buffer }, markers: [0] })
    this.autoDetect()
  }

  setSensitivity(sensitivity: number): void {
    this.set({ sensitivity })
  }

  /** Suggest markers at the transients. */
  autoDetect(): void {
    const src = this.state.source
    if (!src) return
    const channels = Array.from({ length: src.buffer.numberOfChannels }, (_, c) => src.buffer.getChannelData(c))
    const markers = detectOnsets(mixDown(channels), src.buffer.sampleRate, {
      sensitivity: this.state.sensitivity,
      maxSlices: LIMITS.maxPads,
    })
    this.set({ markers })
  }

  /** Markers at equal distances (e.g. 8 or 16 slices of a one-bar loop). */
  divide(n: number): void {
    if (this.state.source) this.set({ markers: equalSlices(this.duration, n) })
  }

  setMarkers(markers: number[]): void {
    const d = this.duration
    const clean = [...new Set(markers.map((m) => Math.min(Math.max(0, m), d)))].sort((a, b) => a - b)
    if (clean[0] !== 0) clean.unshift(0)
    this.set({ markers: clean.slice(0, LIMITS.maxPads) })
  }

  regions(): { start: number; end: number }[] {
    return regionsFrom(this.state.markers, this.duration)
  }

  preview(index: number): void {
    const src = this.state.source
    const r = this.regions()[index]
    if (src && r) this.engine.previewBuffer(src.buffer, r)
  }

  /** Bars of the loop at the song tempo, and the tempo that fits it exactly. */
  loopInfo(): { bars: number; loopBpm: number } | null {
    if (!this.state.source) return null
    return estimateBars(this.duration, this.store.getState().song.bpm)
  }

  /**
   * Put the slices on new pads (as many as the rack has room for) and, if asked,
   * write them in order into a new pattern so the loop plays back as before at
   * the song tempo — then it can be rearranged hit by hit.
   * @returns a message for the status line
   */
  toPads(options: { writePattern: boolean; bars: number }): string {
    const src = this.state.source
    if (!src) return 'Load a sample into the slicer first'
    const regions = this.regions()
    const room = LIMITS.maxPads - this.store.getState().song.pads.length
    if (room <= 0) return `The drum rack is full (${LIMITS.maxPads} pads): remove some pads first`
    const used = regions.slice(0, room)
    const slices = used.map((region) => ({ padId: this.store.addPad()!, region }))
    this.samples.assignSlices(src, slices)

    let patternNote = ''
    if (options.writePattern) {
      const length = Math.min(LIMITS.maxPatternLength, options.bars * LIMITS.stepsPerBar)
      const id = this.store.addPattern()
      if (id) {
        this.store.setPatternLength(length)
        this.store.renamePattern(id, `${src.fileName.replace(/\.[^.]+$/, '')} chops`)
        const taken = new Set<number>()
        slices.forEach(({ padId, region }) => {
          const step = Math.round((region.start / this.duration) * length)
          if (step < length && !taken.has(step)) {
            taken.add(step)
            this.store.setStep(padId, step, DEFAULT_VELOCITY)
          }
        })
        patternNote = ` and wrote them into a new ${options.bars}-bar pattern`
      }
    }
    const cut = regions.length > used.length ? ` (${regions.length - used.length} did not fit)` : ''
    return `Put ${used.length} slices on pads${patternNote}${cut}`
  }
}
