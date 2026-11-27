import type { Note, Pattern } from '../song/types'

/**
 * A helper's proposal for one pattern. It lives next to the author's notes
 * (shown as outlines) and changes nothing until the author accepts it, whole
 * or hit by hit.
 */
export interface Draft {
  /** Short description, e.g. "House drums". */
  label: string
  patternId: string
  /** Proposed full rows for the pads the helper touches. */
  steps: Record<string, number[]>
  /** Proposed full note lists for the tracks the helper touches. */
  notes: Record<string, Note[]>
}

export type CellDiff = 'add' | 'remove' | 'change' | null

export function cellDiff(current: number, proposed: number): CellDiff {
  if (current === proposed) return null
  if (current === 0) return 'add'
  if (proposed === 0) return 'remove'
  return Math.abs(current - proposed) >= 0.01 ? 'change' : null
}

const noteKey = (n: Note) => `${n.start}:${n.pitch}`

export interface NoteDiff {
  /** Proposed notes that the author does not have. */
  added: Note[]
  /** Indices of the author's notes the draft would remove. */
  removed: Set<number>
  /** Indices of the author's notes the draft would change (length / velocity). */
  changed: Set<number>
}

export function diffNotes(current: Note[], proposed: Note[]): NoteDiff {
  const prop = new Map(proposed.map((n) => [noteKey(n), n]))
  const cur = new Set(current.map(noteKey))
  const removed = new Set<number>()
  const changed = new Set<number>()
  current.forEach((n, i) => {
    const p = prop.get(noteKey(n))
    if (!p) removed.add(i)
    else if (p.length !== n.length || Math.abs(p.velocity - n.velocity) >= 0.01) changed.add(i)
  })
  return { added: proposed.filter((n) => !cur.has(noteKey(n))), removed, changed }
}

/** Author's row plus the helper's hits on empty steps; the author's hits stay as they are. */
export function mergeRow(current: number[], generated: number[]): number[] {
  return current.map((v, i) => (v > 0 ? v : (generated[i] ?? 0)))
}

/** Author's notes plus the helper's notes that do not collide with them. */
export function mergeNotes(current: Note[], generated: Note[]): Note[] {
  const taken = new Set(current.map(noteKey))
  return [...current, ...generated.filter((n) => !taken.has(noteKey(n)))]
}

/** The pattern as it would be with the draft accepted. */
export function applyDraft(pattern: Pattern, draft: Draft): Pattern {
  return {
    ...pattern,
    steps: { ...pattern.steps, ...draft.steps },
    notes: { ...pattern.notes, ...draft.notes },
  }
}

export interface DraftSummary {
  add: number
  remove: number
  change: number
}

/** How many hits / notes the draft adds, removes and changes. */
export function summarize(pattern: Pattern, draft: Draft): DraftSummary {
  const s: DraftSummary = { add: 0, remove: 0, change: 0 }
  for (const [id, row] of Object.entries(draft.steps)) {
    const cur = pattern.steps[id] ?? []
    row.forEach((v, i) => {
      const d = cellDiff(cur[i] ?? 0, v)
      if (d) s[d]++
    })
  }
  for (const [id, list] of Object.entries(draft.notes)) {
    const d = diffNotes(pattern.notes[id] ?? [], list)
    s.add += d.added.length
    s.remove += d.removed.size
    s.change += d.changed.size
  }
  return s
}
