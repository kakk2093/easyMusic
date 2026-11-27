import { describe, expect, it } from 'vitest'
import { StepScheduler, type SchedulerTimer } from './scheduler'

/**
 * Simulated world: a fake audio clock and a timer whose ticks arrive with
 * random jitter, like a real browser main thread under load.
 */
function makeSim(seed = 42) {
  let now = 0
  let tickFn: (() => void) | null = null
  let s = seed
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
  const timer: SchedulerTimer = {
    start: (fn) => {
      tickFn = fn
    },
    stop: () => {
      tickFn = null
    },
  }
  const events: { step: number; time: number; abs: number; scheduledAt: number }[] = []
  const sched = new StepScheduler({ now: () => now }, timer, (step, time, abs) =>
    events.push({ step, time, abs, scheduledAt: now }),
  )
  /** Advance the clock by `seconds`, ticking every ~25 ms with up to `jitterMs` extra delay. */
  const run = (seconds: number, jitterMs = 40) => {
    const end = now + seconds
    while (now < end) {
      now += (25 + rand() * jitterMs) / 1000
      tickFn?.()
    }
  }
  return { sched, events, run, now: () => now }
}

describe('StepScheduler', () => {
  it('keeps every step exactly on the grid over 10 minutes despite timer jitter', () => {
    const { sched, events, run } = makeSim()
    sched.setBpm(128)
    sched.start(0.05)
    run(600, 60)
    sched.stop()

    const dur = 60 / 128 / 4
    const start = events[0].time
    expect(events.length).toBeGreaterThan(600 / dur - 10)
    events.forEach((e, i) => {
      expect(e.abs).toBe(i) // no step skipped or duplicated
      expect(e.step).toBe(i % 16)
      // Exact grid position: no accumulated drift.
      expect(Math.abs(e.time - (start + i * dur))).toBeLessThan(1e-9)
      // Always scheduled before it has to sound.
      expect(e.scheduledAt).toBeLessThanOrEqual(e.time)
    })
    expect(sched.dropped).toBe(0)
  })

  it('changes tempo without moving already scheduled steps', () => {
    const { sched, events, run } = makeSim(7)
    sched.setBpm(120)
    sched.start(0.05)
    run(5)
    const before = events.length
    sched.setBpm(174)
    run(5)
    sched.stop()

    const d1 = 60 / 120 / 4
    const d2 = 60 / 174 / 4
    for (let i = 1; i < events.length; i++) {
      const gap = events[i].time - events[i - 1].time
      // The first step at the new tempo still starts one old-tempo step after the last old one.
      expect(Math.abs(gap - (i <= before ? d1 : d2))).toBeLessThan(1e-9)
    }
  })

  it('drops steps instead of bursting when the timer stalls, and stays aligned', () => {
    const { sched, events, run } = makeSim(3)
    sched.setBpm(120)
    sched.start(0.05)
    run(1, 0)
    // Simulate a frozen tab: one tick arrives 2 seconds late.
    run(2, 2000)
    run(1, 0)
    sched.stop()

    const dur = 60 / 120 / 4
    const start = events[0].time
    for (const e of events) {
      expect(Math.abs(e.time - (start + e.abs * dur))).toBeLessThan(1e-9)
    }
    expect(sched.dropped).toBeGreaterThan(0)
  })

  it('schedules nothing after stop', () => {
    const { sched, events, run } = makeSim()
    sched.start()
    run(1)
    sched.stop()
    const n = events.length
    run(1)
    expect(events.length).toBe(n)
  })

  it('swing delays only odd steps and leaves the grid in place', () => {
    const { sched, events, run } = makeSim(11)
    sched.setBpm(120)
    sched.setSwing(1 / 3) // 66% MPC swing, triplet feel
    sched.start(0.05)
    run(30, 40)
    sched.stop()

    const dur = 60 / 120 / 4
    const start = events[0].time
    for (const e of events) {
      const grid = start + e.abs * dur
      const expected = e.step % 2 === 1 ? grid + dur / 3 : grid
      expect(Math.abs(e.time - expected)).toBeLessThan(1e-9)
      expect(e.scheduledAt).toBeLessThanOrEqual(e.time)
    }
  })
})
