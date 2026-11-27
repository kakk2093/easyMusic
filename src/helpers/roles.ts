import type { Pad } from '../song/types'

/** What a pad does in a beat. Helpers write parts by role, then find the pads. */
export const ROLES = ['kick', 'snare', 'clap', 'hat', 'openhat', 'tom', 'rim', 'perc'] as const
export type Role = (typeof ROLES)[number]

/** Short tag as a whole "word" (letters only count as word characters: "BD_909" has the tag "bd"). */
const tag = (t: string) => new RegExp(`(^|[^a-z])(${t})(?![a-z])`, 'i')

const KEYWORDS: [Role, RegExp][] = [
  ['openhat', /open|o[-_ ]?hat/i],
  ['openhat', tag('oh')],
  ['kick', /kick|bass ?drum/i],
  ['kick', tag('bd|kck')],
  ['snare', /snare/i],
  ['snare', tag('sd|snr')],
  ['clap', /clap/i],
  ['clap', tag('cp|clp')],
  ['hat', /hat/i],
  ['hat', tag('hh|ch')],
  ['rim', /rim|stick/i],
  ['rim', tag('rs')],
  ['tom', /tom/i],
  ['perc', /perc|conga|bongo|cow|shaker|tamb|bell|block|clave/i],
]

/** Role of a pad from its built-in sound or its name; null when unknown (e.g. slices). */
export function roleOf(pad: Pad): Role | null {
  if (pad.region) return null
  if (pad.sample && 'builtin' in pad.sample && (ROLES as readonly string[]).includes(pad.sample.builtin)) {
    return pad.sample.builtin as Role
  }
  for (const [role, re] of KEYWORDS) if (re.test(pad.name)) return role
  return null
}

/** First pad for each role. */
export function padsByRole(pads: Pad[]): Partial<Record<Role, string>> {
  const out: Partial<Record<Role, string>> = {}
  for (const pad of pads) {
    const role = roleOf(pad)
    if (role && !out[role]) out[role] = pad.id
  }
  return out
}
