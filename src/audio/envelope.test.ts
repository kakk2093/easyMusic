import { describe, expect, it } from 'vitest'
import { adsrValueAt, scheduleAdsr, timeConstant, type ParamLike } from './envelope'
import type { Adsr } from './synthParams'

/** Minimal AudioParam automation emulator (setValue, linear ramp, setTarget). */
class FakeParam implements ParamLike {
  events: { type: 'set' | 'linear' | 'target'; value: number; time: number; tau?: number }[] = []
  setValueAtTime(value: number, time: number) {
    this.events.push({ type: 'set', value, time })
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ type: 'linear', value, time })
  }
  setTargetAtTime(value: number, time: number, tau: number) {
    this.events.push({ type: 'target', value, time, tau })
  }
  valueAt(t: number): number {
    let v = 0
    let prevTime = 0
    let target: { value: number; time: number; tau: number; from: number } | null = null
    const evs = [...this.events].sort((a, b) => a.time - b.time)
    for (const e of evs) {
      if (e.time > t) {
        if (e.type === 'linear') {
          const from = target ? target.value + (target.from - target.value) * Math.exp(-(prevTime - target.time) / target.tau) : v
          return from + (e.value - from) * ((t - prevTime) / (e.time - prevTime))
        }
        break
      }
      if (target) v = target.value + (target.from - target.value) * Math.exp(-(e.time - target.time) / target.tau)
      target = null
      if (e.type === 'set' || e.type === 'linear') v = e.value
      else target = { value: e.value, time: e.time, tau: e.tau!, from: v }
      prevTime = e.time
    }
    if (target) return target.value + (target.from - target.value) * Math.exp(-(t - target.time) / target.tau)
    return v
  }
}

const env: Adsr = { a: 0.01, d: 0.2, s: 0.5, r: 0.3 }

describe('ADSR envelope', () => {
  it('rises during attack and decays towards sustain', () => {
    expect(adsrValueAt(env, 0.005)).toBeCloseTo(0.5)
    expect(adsrValueAt(env, 0.01)).toBeCloseTo(1)
    expect(adsrValueAt(env, 5)).toBeCloseTo(0.5)
  })

  it('starts the release exactly where the held part ended (no click)', () => {
    for (const held of [0.004, 0.05, 0.15, 1.2]) {
      const p = new FakeParam()
      scheduleAdsr(p, env, 1, 1 + held, 0, 0.8)
      const justBefore = p.valueAt(1 + held - 1e-6)
      const atOff = p.valueAt(1 + held)
      expect(Math.abs(justBefore - atOff)).toBeLessThan(1e-3)
      expect(atOff).toBeCloseTo(0.8 * adsrValueAt(env, held), 3)
    }
  })

  it('is practically silent when the voice is stopped', () => {
    const p = new FakeParam()
    const end = scheduleAdsr(p, env, 0, 0.5, 0, 1)
    expect(end).toBeCloseTo(0.5 + env.r * 1.5)
    expect(p.valueAt(end)).toBeLessThan(0.01)
    expect(timeConstant(0.3)).toBeCloseTo(0.075)
  })

  it('works between two non-zero levels (filter cutoff)', () => {
    const p = new FakeParam()
    scheduleAdsr(p, env, 0, 1, 200, 3200)
    expect(p.valueAt(0)).toBe(200)
    expect(p.valueAt(env.a)).toBeCloseTo(3200)
    expect(p.valueAt(0.9)).toBeCloseTo(200 + 3000 * 0.5, 0)
    expect(p.valueAt(10)).toBeCloseTo(200, 0)
  })
})
