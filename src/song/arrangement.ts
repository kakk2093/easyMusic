import type { Pattern, Song } from './types'
import { LIMITS } from './types'

const BAR = LIMITS.stepsPerBar

/** One pattern playing at one of its steps. */
export interface Slice {
  pattern: Pattern
  /** Step inside the pattern. */
  step: number
  /** Clip that plays it (null in pattern mode). */
  clipId: string | null
}

/** End of the last clip, in steps (0 for an empty song). */
export function songEnd(song: Pick<Song, 'arrangement'>): number {
  return song.arrangement.clips.reduce((end, c) => Math.max(end, c.start + c.length), 0)
}

/** Range Song mode plays: the loop region, or the whole song rounded up to full bars (at least one bar). */
export function playRange(song: Song): { start: number; end: number } {
  const loop = song.arrangement.loop
  if (loop && loop.end > loop.start) return loop
  return { start: 0, end: Math.max(BAR, Math.ceil(songEnd(song) / BAR) * BAR) }
}

/** What plays at song step `songStep`: every clip covering it, at its pattern-local step. */
export function slicesAt(song: Song, songStep: number): Slice[] {
  const out: Slice[] = []
  for (const clip of song.arrangement.clips) {
    if (songStep < clip.start || songStep >= clip.start + clip.length) continue
    const pattern = song.patterns.find((p) => p.id === clip.pattern)
    if (!pattern) continue
    out.push({ pattern, step: (songStep - clip.start) % pattern.length, clipId: clip.id })
  }
  return out
}

/** Bar number (1-based) and beat/step text for a song step. */
export function positionLabel(step: number): string {
  const s = Math.max(0, step)
  return `${Math.floor(s / BAR) + 1}.${Math.floor((s % BAR) / 4) + 1}.${(s % 4) + 1}`
}
