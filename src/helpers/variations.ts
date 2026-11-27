import { inScale, snapToScale, type SongKey } from '../music/scale'
import type { Note, Pad, Pattern } from '../song/types'
import { between, chance, pick, rng } from './random'
import { padsByRole, roleOf } from './roles'

export const DRUM_VARIATIONS = {
  humanize: 'Humanize velocities',
  ghosts: 'Add ghost notes',
  fill: 'Fill at the end',
  thin: 'Thin out',
  shift: 'Move some hits',
} as const
export type DrumVariation = keyof typeof DRUM_VARIATIONS

export const NOTE_VARIATIONS = {
  humanize: 'Humanize velocities',
  melody: 'Change some notes (in key)',
  octaves: 'Octave jumps',
  thin: 'Thin out',
  rhythm: 'Split / join notes',
} as const
export type NoteVariation = keyof typeof NOTE_VARIATIONS

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r2 = (v: number) => Math.round(v * 100) / 100

/** Main hits a variation must not touch: kicks on the beat, snare / clap backbeats. */
function isAnchor(role: string | null, step: number): boolean {
  if (role === 'kick') return step % 4 === 0
  if (role === 'snare' || role === 'clap') return step % 8 === 4
  return false
}

/** A variation of the drum part of a pattern: returns proposed rows for every pad. */
export function varyDrums(kind: DrumVariation, pattern: Pattern, pads: Pad[], amount: number, seed: number): Record<string, number[]> {
  const r = rng(seed)
  const len = pattern.length
  const out: Record<string, number[]> = {}
  const roles = padsByRole(pads)
  for (const pad of pads) {
    const role = roleOf(pad)
    const row = (pattern.steps[pad.id] ?? new Array<number>(len).fill(0)).slice()
    switch (kind) {
      case 'humanize':
        for (let i = 0; i < len; i++) if (row[i] > 0) row[i] = r2(clamp(row[i] * (1 + between(r, -0.3, 0.3) * amount), 0.05, 1))
        break
      case 'ghosts':
        if (role === 'hat') {
          for (let i = 0; i < len; i++) if (row[i] === 0 && chance(r, amount * 0.5)) row[i] = r2(between(r, 0.2, 0.35))
        }
        if (role === 'snare') {
          for (let i = 0; i < len; i++) {
            const nearHit = row[i - 1] > 0.5 || row[i + 1] > 0.5
            if (row[i] === 0 && nearHit && chance(r, amount * 0.5)) row[i] = r2(between(r, 0.2, 0.3))
          }
        }
        break
      case 'thin':
        for (let i = 0; i < len; i++) if (row[i] > 0 && !isAnchor(role, i) && chance(r, amount * 0.5)) row[i] = 0
        break
      case 'shift':
        if (role === 'kick') break
        for (let i = 0; i < len; i++) {
          if (row[i] === 0 || isAnchor(role, i) || !chance(r, amount * 0.35)) continue
          const to = i + pick(r, [-1, 1])
          if (to >= 0 && to < len && row[to] === 0) {
            row[to] = row[i]
            row[i] = 0
          }
        }
        break
      case 'fill':
        break
    }
    out[pad.id] = row
  }
  if (kind === 'fill' && len >= 8) {
    const from = len - 4
    const roll = roles.snare ?? roles.clap
    if (roll) for (let i = from; i < len; i++) if (chance(r, 0.4 + amount * 0.6)) out[roll][i] = r2(0.4 + ((i - from) / 4) * 0.5)
    if (roles.tom) {
      out[roles.tom][from + 1] = 0.7
      out[roles.tom][from + 3] = 0.8
    }
    // Make room: no kick in the last beat except its downbeat.
    if (roles.kick) for (let i = from + 1; i < len; i++) out[roles.kick][i] = 0
  }
  return out
}

/** A variation of a synth track's notes in a pattern. Results stay in the song key. */
export function varyNotes(kind: NoteVariation, notes: Note[], key: SongKey, length: number, amount: number, seed: number): Note[] {
  const r = rng(seed)
  const out: Note[] = []
  for (const n of notes) {
    switch (kind) {
      case 'humanize':
        out.push({ ...n, velocity: r2(clamp(n.velocity * (1 + between(r, -0.3, 0.3) * amount), 0.05, 1)) })
        break
      case 'melody': {
        if (n.start % 16 !== 0 && chance(r, 0.15 + amount * 0.5)) {
          // Move up or down by one or two steps of the scale.
          let p = n.pitch
          const dir = pick(r, [-1, 1])
          const steps = pick(r, [1, 1, 2])
          for (let k = 0; k < steps; k++) {
            p += dir
            while (!inScale(p, key)) p += dir
          }
          out.push({ ...n, pitch: snapToScale(p, key) })
        } else out.push(n)
        break
      }
      case 'octaves':
        out.push(n.start % 4 !== 0 && chance(r, amount * 0.4) ? { ...n, pitch: n.pitch + pick(r, [12, -12]) } : n)
        break
      case 'thin':
        if (n.start % 16 === 0 || !chance(r, amount * 0.45)) out.push(n)
        break
      case 'rhythm':
        if (n.length >= 2 && chance(r, amount * 0.5)) {
          const half = Math.floor(n.length / 2)
          out.push({ ...n, length: half }, { ...n, start: n.start + half, length: n.length - half, velocity: r2(n.velocity * 0.85) })
        } else out.push(n)
        break
    }
  }
  if (kind === 'rhythm') {
    // Join some neighbouring equal notes into one longer note.
    out.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i]
      const b = out.find((x) => x.pitch === a.pitch && x.start === a.start + a.length)
      if (b && a.start + a.length + b.length <= length && chance(r, amount * 0.3)) {
        a.length += b.length
        out.splice(out.indexOf(b), 1)
      }
    }
  }
  return out.filter((n) => n.pitch >= 0 && n.pitch <= 127)
}
