/**
 * Lookahead step scheduler ("A Tale of Two Clocks" pattern).
 *
 * A coarse timer (main thread or worker) wakes up every `intervalMs` and
 * schedules every step whose start time falls inside the lookahead window,
 * using the precise audio clock. Step times are always computed from an
 * anchor (`anchorTime + n * stepDuration`) instead of being accumulated, so
 * there is no floating-point drift no matter how long the loop plays, and
 * timer jitter never moves a note.
 *
 * Pure TypeScript, no DOM / Web Audio dependency: the clock and timer are
 * injected, which makes it unit-testable with a fake clock.
 */

export interface SchedulerClock {
  /** Current time of the audio clock, seconds. */
  now(): number
}

export interface SchedulerTimer {
  start(tick: () => void, intervalMs: number): void
  stop(): void
}

/**
 * Called once per step, ahead of time.
 * @param step   step index inside the pattern (0 .. length-1)
 * @param time   exact audio-clock time when the step must sound
 * @param absStep absolute step counter since play started
 */
export type StepCallback = (step: number, time: number, absStep: number) => void

export interface SchedulerOptions {
  /** How far ahead to schedule, seconds. */
  lookahead?: number
  /** Timer interval, milliseconds. */
  intervalMs?: number
  /**
   * Steps that are already later than this (seconds) when the timer finally
   * wakes up (e.g. the tab was frozen) are dropped instead of played in a burst.
   * The grid itself stays aligned.
   */
  maxLateness?: number
  /** Steps per beat (4 = sixteenth notes). */
  stepsPerBeat?: number
}

export class StepScheduler {
  readonly lookahead: number
  readonly intervalMs: number
  readonly maxLateness: number
  readonly stepsPerBeat: number

  private readonly clock: SchedulerClock
  private readonly timer: SchedulerTimer
  private readonly onStep: StepCallback

  private bpm = 120
  private length = 16
  /** Delay of every second step, as a fraction of a step (0 = straight). */
  private swing = 0
  private running = false
  private anchorTime = 0
  private anchorStep = 0
  private nextStep = 0
  /** Number of steps dropped because the timer woke up too late. */
  dropped = 0

  constructor(clock: SchedulerClock, timer: SchedulerTimer, onStep: StepCallback, options: SchedulerOptions = {}) {
    this.clock = clock
    this.timer = timer
    this.onStep = onStep
    this.lookahead = options.lookahead ?? 0.12
    this.intervalMs = options.intervalMs ?? 25
    this.maxLateness = options.maxLateness ?? 0.05
    this.stepsPerBeat = options.stepsPerBeat ?? 4
  }

  get isRunning(): boolean {
    return this.running
  }

  get tempo(): number {
    return this.bpm
  }

  get patternLength(): number {
    return this.length
  }

  get stepDuration(): number {
    return 60 / this.bpm / this.stepsPerBeat
  }

  /** Audio-clock time of absolute step `absStep` under the current tempo. */
  timeOfStep(absStep: number): number {
    return this.anchorTime + (absStep - this.anchorStep) * this.stepDuration
  }

  /** Time the loop started (step 0), only meaningful while running at a constant tempo. */
  get startTime(): number {
    return this.timeOfStep(0)
  }

  start(startDelay = 0.05): void {
    if (this.running) return
    this.running = true
    this.anchorTime = this.clock.now() + startDelay
    this.anchorStep = 0
    this.nextStep = 0
    this.dropped = 0
    this.timer.start(() => this.tick(), this.intervalMs)
    this.tick()
  }

  stop(): void {
    if (!this.running) return
    this.running = false
    this.timer.stop()
  }

  setBpm(bpm: number): void {
    if (!Number.isFinite(bpm) || bpm <= 0) return
    if (this.running) {
      // Re-anchor at the first not-yet-scheduled step: everything already
      // scheduled keeps its time, the new tempo applies from there on.
      this.anchorTime = this.timeOfStep(this.nextStep)
      this.anchorStep = this.nextStep
    }
    this.bpm = bpm
  }

  /**
   * Swing: every odd step (the second sixteenth of each eighth) is played
   * `fraction` of a step late. The grid itself is untouched, so changing swing
   * never shifts the even steps or accumulates drift.
   */
  setSwing(fraction: number): void {
    if (Number.isFinite(fraction)) this.swing = Math.min(0.75, Math.max(0, fraction))
  }

  get swingFraction(): number {
    return this.swing
  }

  setLength(length: number): void {
    if (Number.isInteger(length) && length > 0) this.length = length
  }

  /** Exposed for tests; normally driven by the timer. */
  tick(): void {
    if (!this.running) return
    const now = this.clock.now()
    const horizon = now + this.lookahead
    for (;;) {
      const time = this.timeOfStep(this.nextStep)
      if (time >= horizon) break
      if (time >= now - this.maxLateness) {
        const step = this.nextStep % this.length
        const offset = step % 2 === 1 ? this.swing * this.stepDuration : 0
        this.onStep(step, time + offset, this.nextStep)
      } else {
        this.dropped++
      }
      this.nextStep++
    }
  }
}
