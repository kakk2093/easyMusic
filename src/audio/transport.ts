import type { Song } from '../song/types'
import type { AudioEngine } from './engine'
import { StepScheduler, type SchedulerTimer } from './scheduler'
import { WorkerTimer } from './timer'

interface QueuedStep {
  step: number
  time: number
}

/** One record per scheduled step, kept for timing diagnostics. */
export interface StepLogEntry {
  absStep: number
  time: number
  scheduledAt: number
}

/**
 * Play/Stop, tempo and the playhead. Reads the current song through
 * `getSong` at schedule time, so edits made while playing are heard on the
 * next pass without restarting anything.
 */
export class Transport {
  readonly scheduler: StepScheduler
  private readonly engine: AudioEngine
  private readonly getSong: () => Song
  private queue: QueuedStep[] = []
  private rafId = 0
  private current = -1
  private readonly listeners = new Set<() => void>()
  /** Ring buffer of recently scheduled steps (diagnostics / tests). */
  readonly log: StepLogEntry[] = []
  private static readonly LOG_SIZE = 4096

  constructor(engine: AudioEngine, getSong: () => Song, timer: SchedulerTimer = new WorkerTimer()) {
    this.engine = engine
    this.getSong = getSong
    this.scheduler = new StepScheduler({ now: () => engine.now }, timer, (step, time, abs) => this.onStep(step, time, abs))
  }

  get isPlaying(): boolean {
    return this.scheduler.isRunning
  }

  /** Step currently heard, or -1 when stopped. */
  get currentStep(): number {
    return this.current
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
    const song = this.getSong()
    this.scheduler.setBpm(song.bpm)
    this.scheduler.setLength(song.patterns[0]?.length ?? 16)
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
    const song = this.getSong()
    const pattern = song.patterns[0]
    if (pattern) {
      // Sidechain: hits of the trigger pad duck the channels that ask for it
      // (even when the trigger pad is muted: a silent "ghost kick" can pump).
      const trigger = song.mixer.sidechainSource
      if (trigger && (pattern.steps[trigger]?.[step] ?? 0) > 0) this.engine.mixer.duckAt(time)
      const anySolo = song.pads.some((p) => p.solo) || song.tracks.some((t) => t.solo)
      for (const pad of song.pads) {
        if (pad.mute || (anySolo && !pad.solo)) continue
        const velocity = pattern.steps[pad.id]?.[step] ?? 0
        if (velocity > 0) this.engine.playVoice(pad, time, velocity)
      }
      const stepDuration = this.scheduler.stepDuration
      for (const track of song.tracks) {
        if (track.mute || (anySolo && !track.solo)) continue
        for (const note of pattern.notes[track.id] ?? []) {
          if (note.start !== step) continue
          this.engine.playSynthNote(track.id, track.synth, note.pitch, time, note.length * stepDuration, note.velocity)
        }
      }
    }
    this.queue.push({ step, time })
    if (this.log.length >= Transport.LOG_SIZE) this.log.shift()
    this.log.push({ absStep, time, scheduledAt: this.engine.now })
  }

  /** Advance the visual playhead to the step that is actually being heard. */
  private frame = (): void => {
    const heardTime = this.engine.now - this.engine.outputLatency
    let next = this.current
    while (this.queue.length > 0 && this.queue[0].time <= heardTime) {
      next = this.queue.shift()!.step
    }
    if (next !== this.current) {
      this.current = next
      this.emit()
    }
    if (this.isPlaying) this.rafId = requestAnimationFrame(this.frame)
  }
}
