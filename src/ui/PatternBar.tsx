import { useState } from 'react'
import { store } from '../state/app'
import { LIMITS } from '../song/types'
import { useAppState } from './hooks'
import { patternColor } from './patternColor'

/** Pattern chooser above the editors: select, rename (double-click), new, duplicate, delete. */
export function PatternBar() {
  const patterns = useAppState((s) => s.song.patterns)
  const currentId = useAppState((s) => s.currentPatternId)
  const clips = useAppState((s) => s.song.arrangement.clips)
  const [renaming, setRenaming] = useState<string | null>(null)
  const full = patterns.length >= LIMITS.maxPatterns

  return (
    <div className="pattern-bar">
      <span className="rack-hint">Patterns</span>
      {patterns.map((p, i) => (
        <div
          key={p.id}
          className={`pattern-chip${p.id === currentId ? ' active' : ''}`}
          style={{ ['--pc' as string]: patternColor(i) }}
        >
          {renaming === p.id ? (
            <input
              className="pad-rename"
              autoFocus
              defaultValue={p.name}
              onBlur={(e) => {
                store.renamePattern(p.id, e.currentTarget.value.trim() || p.name)
                setRenaming(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') setRenaming(null)
              }}
            />
          ) : (
            <button
              className="pattern-name"
              onClick={() => store.selectPattern(p.id)}
              onDoubleClick={() => setRenaming(p.id)}
              title={`${p.length / 16} bar(s) · click to edit, double-click to rename`}
            >
              {p.name}
            </button>
          )}
          {patterns.length > 1 && (
            <button
              className="icon-btn"
              title="Delete pattern (and its clips on the timeline)"
              onClick={() => {
                const used = clips.filter((c) => c.pattern === p.id).length
                if (used === 0 || window.confirm(`Delete "${p.name}" and its ${used} clip(s) on the timeline?`)) {
                  store.removePattern(p.id)
                }
              }}
            >
              ×
            </button>
          )}
        </div>
      ))}
      <button className="btn small" disabled={full} onClick={() => store.addPattern()} title="New empty pattern">
        + New
      </button>
      <button
        className="btn small"
        disabled={full}
        onClick={() => store.duplicatePattern()}
        title="Copy the current pattern to make a variation"
      >
        Duplicate
      </button>
    </div>
  )
}
