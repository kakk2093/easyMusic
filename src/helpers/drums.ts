import type { Pad } from '../song/types'
import { chance, rng, type Rand } from './random'
import { padsByRole, type Role } from './roles'

/**
 * One bar per role. Characters:
 *   X accent (1.0)   x hit (0.85)   o soft (0.55)
 *   ? maybe — a hit with probability = density
 *   g ghost — a quiet hit (0.3) with probability = density × 0.7
 *   . rest
 */
type Parts = Partial<Record<Role, string>>

export interface Genre {
  label: string
  bpm: number
  swing: number
  parts: Parts
}

export const GENRES = {
  house: {
    label: 'House',
    bpm: 124,
    swing: 54,
    parts: {
      kick: 'X...x...X...x...',
      clap: '....x.......x...',
      hat: 'g.x.g.x.g.x.g.x?',
      openhat: '..?...?...?...?.',
      perc: '...?..?....?..?.',
      rim: '......g.......g.',
    },
  },
  techno: {
    label: 'Techno',
    bpm: 130,
    swing: 50,
    parts: {
      kick: 'X...x...X...x...',
      hat: 'o?x?o?x?o?x?o?x?',
      openhat: '..x...x...x...x.',
      clap: '....?.......?...',
      rim: '...?..?....?..?.',
      perc: '.?....?..?....?.',
    },
  },
  breakbeat: {
    label: 'Breakbeat',
    bpm: 130,
    swing: 52,
    parts: {
      kick: 'X.....?...x..?..',
      snare: '....x..g....x..?',
      hat: 'x.o.x.o.x.o.x.o?',
      openhat: '..............?.',
      perc: '......?.......?.',
    },
  },
  dnb: {
    label: 'Drum & bass',
    bpm: 174,
    swing: 50,
    parts: {
      kick: 'X.........x..?..',
      snare: '....x..g.?..x..g',
      hat: 'x.o.x.o.x.o.x.o.',
      openhat: '......?.......?.',
      rim: '...g......g.....',
    },
  },
  trap: {
    label: 'Trap',
    bpm: 140,
    swing: 50,
    parts: {
      kick: 'X......?..x...?.',
      snare: '........x.......',
      clap: '........x.......',
      hat: 'xoxoxoxoxoxo?o??',
      openhat: '...........?....',
    },
  },
  garage: {
    label: 'UK garage',
    bpm: 132,
    swing: 58,
    parts: {
      kick: 'X.......?.x.....',
      snare: '....x.......x...',
      hat: '..x.?.x.?.x.?.x.',
      rim: '.?....g...?...g.',
      openhat: '......?.......?.',
    },
  },
} satisfies Record<string, Genre>

export type GenreId = keyof typeof GENRES

/** If the rack has no pad for a role, these roles may stand in. */
const FALLBACK: Partial<Record<Role, Role[]>> = {
  clap: ['snare'],
  snare: ['clap'],
  rim: ['perc'],
  perc: ['rim'],
}

function hit(r: Rand, c: string, density: number): number {
  switch (c) {
    case 'X':
      return 1
    case 'x':
      return 0.85
    case 'o':
      return 0.55
    case '?':
      return chance(r, density) ? 0.7 : 0
    case 'g':
      return chance(r, density * 0.7) ? 0.3 : 0
    default:
      return 0
  }
}

export interface DrumOptions {
  /** 0..1: how many of the optional hits appear. */
  density: number
  seed: number
  /** Snare / tom roll in the last beat of the pattern. */
  fill: boolean
}

export interface DrumDraft {
  /** Proposed rows by pad id. */
  steps: Record<string, number[]>
  /** Roles of the genre that have no pad in the rack. */
  missing: Role[]
}

/** A drum pattern of `length` steps in the style of a genre, written onto the rack's pads by role. */
export function generateDrums(genre: GenreId, pads: Pad[], length: number, opts: DrumOptions): DrumDraft {
  const r = rng(opts.seed)
  const byRole = padsByRole(pads)
  const parts = GENRES[genre].parts as Parts
  const steps: Record<string, number[]> = {}
  const missing: Role[] = []

  for (const [role, bar] of Object.entries(parts) as [Role, string][]) {
    const padId = byRole[role] ?? (FALLBACK[role] ?? []).map((f) => byRole[f]).find(Boolean)
    if (!padId) {
      missing.push(role)
      continue
    }
    const row = steps[padId] ?? new Array<number>(length).fill(0)
    for (let i = 0; i < length; i++) row[i] = Math.max(row[i], hit(r, bar[i % bar.length], opts.density))
    steps[padId] = row
  }

  if (opts.fill && length >= 8) {
    const from = length - 4
    const roll = byRole.snare ?? byRole.clap
    if (roll) {
      const row = steps[roll] ?? new Array<number>(length).fill(0)
      for (let i = from; i < length; i++) if (chance(r, 0.5 + opts.density * 0.5)) row[i] = 0.4 + ((i - from) / 4) * 0.5
      steps[roll] = row
    }
    if (byRole.tom) {
      const row = steps[byRole.tom] ?? new Array<number>(length).fill(0)
      row[from + 1] = 0.7
      row[from + 3] = chance(r, 0.5) ? 0.8 : 0
      steps[byRole.tom] = row
    }
  }
  return { steps, missing }
}
