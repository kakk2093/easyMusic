import { useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { BUILTIN_DRUMS, BUILTIN_LABELS } from '../audio/drumSynth'
import { engine, library, slicer } from '../state/app'
import { LIBRARY_DRAG_TYPE } from '../state/library'

const MAX_SHOWN = 400

/** Decoded previews, most recent last (small cache so clicking around is instant). */
const previewCache = new Map<string, AudioBuffer>()

async function previewEntry(id: string): Promise<void> {
  let buf = previewCache.get(id)
  if (!buf) {
    buf = await engine.decode(await (await library.getFile(id)).arrayBuffer())
    previewCache.set(id, buf)
    if (previewCache.size > 24) previewCache.delete(previewCache.keys().next().value!)
  }
  engine.previewBuffer(buf)
}

/** Payload carried when dragging from the library. */
export type LibraryDrag = { kind: 'file'; id: string } | { kind: 'builtin'; name: string }

/**
 * Sample browser. Click = listen, drag onto a pad = load it there,
 * double-click = open in the slicer. Files are copied into the project when used.
 */
export function LibraryPanel({ onMessage, onOpenSlicer }: { onMessage: (m: string) => void; onOpenSlicer: () => void }) {
  const state = useSyncExternalStore(library.subscribe, library.getState)
  const [query, setQuery] = useState('')
  const [playing, setPlaying] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const folders = typeof window.showDirectoryPicker === 'function'

  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return state.entries.filter((e) => {
      const text = `${e.folder}/${e.name}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
  }, [state.entries, query])

  const startDrag = (e: React.DragEvent, data: LibraryDrag) => {
    e.dataTransfer.setData(LIBRARY_DRAG_TYPE, JSON.stringify(data))
    e.dataTransfer.effectAllowed = 'copy'
  }

  const fail = (e: unknown) => {
    if (e instanceof DOMException && e.name === 'AbortError') return
    onMessage(`Library: ${(e as Error).message}`)
  }

  return (
    <aside className="library">
      <div className="lib-head">
        <span className="syn-title">Library</span>
        {folders && (
          <button className="btn small" onClick={() => library.chooseFolder().catch(fail)} title="Choose your samples folder">
            Folder…
          </button>
        )}
        <button className="btn small" onClick={() => fileInput.current?.click()} title="Add audio files to the list">
          Add files…
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept="audio/*,.wav,.aif,.aiff,.flac,.ogg,.mp3"
          hidden
          onChange={(e) => {
            if (e.currentTarget.files) library.addFiles(e.currentTarget.files)
            e.currentTarget.value = ''
          }}
        />
      </div>
      {state.needsReconnect && (
        <button className="btn small primary lib-reconnect" onClick={() => library.reconnect().catch(fail)}>
          Open “{state.folderName}” again
        </button>
      )}
      {state.folderName && !state.needsReconnect && (
        <div className="lib-folder" title="Library folder">
          {state.scanning ? 'Scanning…' : `${state.folderName} · ${state.entries.length} files`}
        </div>
      )}
      {state.message && <div className="lib-folder">{state.message}</div>}
      <input
        className="lib-search"
        placeholder="Search: kick 909, break…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="lib-list">
        <div className="lib-group">Built-in drums</div>
        {BUILTIN_DRUMS.filter((n) => !query || BUILTIN_LABELS[n].toLowerCase().includes(query.toLowerCase())).map((n) => (
          <div
            key={n}
            className="lib-item"
            draggable
            onDragStart={(e) => startDrag(e, { kind: 'builtin', name: n })}
            onClick={() => engine.previewBuffer(engine.builtinBuffer(n))}
            title="Click to listen, drag onto a pad"
          >
            <span className="lib-icon">♪</span>
            <span className="lib-name">{BUILTIN_LABELS[n]}</span>
          </div>
        ))}
        {matches.length > 0 && <div className="lib-group">Files</div>}
        {matches.slice(0, MAX_SHOWN).map((e) => (
          <div
            key={e.id}
            className={`lib-item${playing === e.id ? ' playing' : ''}`}
            draggable
            onDragStart={(ev) => startDrag(ev, { kind: 'file', id: e.id })}
            onClick={() => {
              setPlaying(e.id)
              previewEntry(e.id).catch((err) => onMessage(`Cannot play ${e.name}: ${(err as Error).message}`))
            }}
            onDoubleClick={() => {
              library
                .getFile(e.id)
                .then(async (f) => slicer.load(f.name, await f.arrayBuffer()))
                .then(() => {
                  onOpenSlicer()
                  onMessage(`Opened ${e.name} in the slicer`)
                })
                .catch(fail)
            }}
            title={`${e.folder ? `${e.folder}/` : ''}${e.name}\nClick to listen · drag onto a pad · double-click: slicer`}
          >
            <span className="lib-icon">▸</span>
            <span className="lib-name">{e.name}</span>
            {e.folder && <span className="lib-path">{e.folder}</span>}
          </div>
        ))}
        {matches.length > MAX_SHOWN && (
          <div className="lib-more">{matches.length - MAX_SHOWN} more — type to narrow down</div>
        )}
        {state.entries.length === 0 && !state.scanning && (
          <div className="lib-more">Choose your samples folder or add files. Drag a sample onto a pad to use it.</div>
        )}
      </div>
    </aside>
  )
}
