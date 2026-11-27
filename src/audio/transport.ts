import { playRange, slicesAt, type Slice } from '../song/arrangement'
import { playStep } from '../song/playback'
import type { Song } from '../song/types'
import type { AudioEngine } from './engine'
import { StepScheduler, type SchedulerTimer } from './scheduler'
import { WorkerTimer } from './timer'

/** Pattern mode loops the pattern being edited; Song mode plays the timeline. */
export type PlayMode = 'pattern' | 'song'

export interface PlayContext {
  song: Song
  mode: PlayMode
  /** Pattern being edited (looped in Pattern mode). */
  patternId: string
}

interface QueuedStep {
  /** Step of the edited pattern being heard, -1 if that pattern is not playing. */
  patternStep: number
  /** Song step being heard, -1 in Pattern mode. */
  songStep: number
  time: number
}

/** One record per scheduled step, kept for timing diagnostics. */
export interface StepLogEntry {
  absStep: number
  time: number
  scheduledAt: number
}

/**
 * Play/Stop, tempo and the playhead. Reads the current song and mode through
 * `getContext` at schedule time, so edits made while playing are heard on the
 * next pass without restarting anything.
 */
export class Transport {
  readonly scheduler: StepScheduler
  private readonly engine: AudioEngine
  private readonly getContext: () => PlayContext
  private queue: QueuedStep[] = []
  private rafId = 0
  private current = -1
  private currentSong = -1
  private readonly listeners = new Set<() => void>()
  /** Ring buffer of recently scheduled steps (diagnostics / tests). */
  readonly log: StepLogEntry[] = []
  private static readonly LOG_SIZE = 4096

  constructor(engine: AudioEngine, getContext: () => PlayContext, timer: SchedulerTimer = new WorkerTimer()) {
    this.engine = engine
    this.getContext = getContext
    this.scheduler = new StepScheduler({ now: () => engine.now }, timer, (step, time, abs) => this.onStep(step, time, abs))
  }

  get isPlaying(): boolean {
    return this.scheduler.isRunning
  }

  /** Step of the edited pattern currently heard, or -1. */
  get currentStep(): number {
    return this.current
  }

  /** Song step currently heard (Song mode), or -1. */
  get currentSongStep(): number {
    return this.currentSong
  }

  /** Length of the loop the scheduler cycles through in the given context. */
  static loopLength(ctx: PlayContext): number {
    if (ctx.mode === 'song') {
      const r = playRange(ctx.song)
      return r.end - r.start
    }
    return (ctx.song.patterns.find((p) => p.id === ctx.patternId) ?? ctx.song.patterns[0])?.length ?? 16
  }

  /** Re-read the loop length (mode, pattern, timeline or loop region changed). */
  refreshLength(): void {
    this.scheduler.setLength(Transport.loopLength(this.getContext()))
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit(): void {
    for (const fn of this.listeners) fn()
  }

  async play(): Promise<void> {
    if (this.isPlaying) return
    await this.engine.resume()
    const ctx = this.getContext()
    this.scheduler.setBpm(ctx.song.bpm)
    this.scheduler.setLength(Transport.loopLength(ctx))
    this.queue = []
    this.log.length = 0
    this.scheduler.start()
    this.rafId = requestAnimationFrame(this.frame)
    this.emit()
  }

  stop(): void {
    if (!this.isPlaying) return
    this.scheduler.stop()
    this.engine.stopAllSynths()
    this.engine.mixer.resetDucks()
    cancelAnimationFrame(this.rafId)
    this.queue = []
    this.current = -1
    this.currentSong = -1
    this.emit()
  }

  toggle(): void {
    if (this.isPlaying) this.stop()
    else void this.play()
  }

  setBpm(bpm: number): void {
    this.scheduler.setBpm(bpm)
  }

  setLength(length: number): void {
    this.scheduler.setLength(length)
  }

  setSwing(fraction: number): void {
    this.scheduler.setSwing(fraction)
  }

  private onStep(step: number, time: number, absStep: number): void {
    const { song, mode, patternId } = this.getContext()
    let slices: Slice[]
    let songStep = -1
    if (mode === 'song') {
      songStep = playRange(song).start + step
      slices = slicesAt(song, songStep)
    } else {
      const pattern = song.patterns.find((p) => p.id === patternId) ?? song.patterns[0]
      slices = pattern ? [{ pattern, step: step % pattern.length, clipId: null }] : []
    }
    playStep(this.engine, song, slices, time, this.scheduler.stepDuration)
    const mine = slices.find((s) => s.pattern.id === patternId)
    this.queue.push({ patternStep: mine ? mine.step : -1, songStep, time })
    if (this.log.length >= Transport.LOG_SIZE) this.log.shift()
    this.log.push({ absStep, time, scheduledAt: this.engine.now })
  }

  /** Advance the visual playhead to the step that is actually being heard. */
  private frame = (): void => {
    const heardTime = this.engine.now - this.engine.outputLatency
    let next: QueuedStep | null = null
    while (this.queue.length > 0 && this.queue[0].time <= heardTime) next = this.queue.shift()!
    if (next && (next.patternStep !== this.current || next.songStep !== this.currentSong)) {
      this.current = next.patternStep
      this.currentSong = next.songStep
      this.emit()
    }
    if (this.isPlaying) this.rafId = requestAnimationFrame(this.frame)
  }
}
