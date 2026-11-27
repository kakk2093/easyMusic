import type { Adsr } from './synthParams'

/** The subset of AudioParam used here (lets tests use a fake). */
export interface ParamLike {
  setValueAtTime(value: number, time: number): unknown
  linearRampToValueAtTime(value: number, time: number): unknown
  setTargetAtTime(target: number, time: number, timeConstant: number): unknown
}

/** Time constant for setTargetAtTime so the curve is ~98% done after `seconds`. */
export const timeConstant = (seconds: number) => Math.max(seconds, 0.001) / 4

/** Release lasts this many `r` before the voice is stopped (e^-6 ≈ 0.25% left). */
export const RELEASE_TAIL = 1.5

/**
 * Normalized (0..1) envelope value `dt` seconds after note-on while the note is held.
 * Matches exactly what scheduleAdsr makes the AudioParam do.
 */
export function adsrValueAt(env: Adsr, dt: number): number {
  if (dt <= 0) return 0
  if (dt < env.a) return dt / env.a
  return env.s + (1 - env.s) * Math.exp(-(dt - env.a) / timeConstant(env.d))
}

/**
 * Schedule a complete ADSR on `param`, going from `base` to `peak`.
 * The note is held from `t0` to `tOff` (both known in advance, since notes are
 * scheduled ahead). The value at `tOff` is computed analytically, so the
 * release starts exactly where the held part ended, with no jump and without
 * cancelAndHoldAtTime (which Firefox lacks).
 *
 * @returns time at which the release has faded out and the voice can stop
 */
export function scheduleAdsr(param: ParamLike, env: Adsr, t0: number, tOff: number, base: number, peak: number): number {
  const scale = (x: number) => base + (peak - base) * x
  const held = Math.max(0, tOff - t0)
  param.setValueAtTime(base, t0)
  if (held <= env.a) {
    // Released during the attack: ramp only as far as the attack got.
    param.linearRampToValueAtTime(scale(adsrValueAt(env, held)), t0 + held)
  } else {
    param.linearRampToValueAtTime(peak, t0 + env.a)
    param.setTargetAtTime(scale(env.s), t0 + env.a, timeConstant(env.d))
    param.setValueAtTime(scale(adsrValueAt(env, held)), tOff)
  }
  param.setTargetAtTime(base, tOff, timeConstant(env.r))
  return tOff + env.r * RELEASE_TAIL
}
