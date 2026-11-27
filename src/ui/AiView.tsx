import { useRef, useState, useSyncExternalStore } from 'react'
import { ai, library, samples, slicer, store } from '../state/app'
import type { AiResult, AiTask } from '../state/ai'
import { LIMITS } from '../song/types'
import { previewEntry } from './preview'

const isAudio = (f: File) => f.type.startsWith('audio/') || /\.(wav|wave|aif|aiff|mp3|ogg|flac)$/i.test(f.name)

function TaskLine({ task }: { task: AiTask | undefined }) {
  if (!task) return null
  if (task.error) return <div className="ai-error">Error: {task.error}</div>
  return (
    <div className="ai-progress">
      <div className="ai-bar">
        <div style={{ width: `${Math.round(task.progress * 100)}%` }} />
      </div>
      <span>{task.message || 'Working…'}</span>
    </div>
  )
}

/** Audio files an AI job produced (they are already in the library). */
function ResultCard({ result, onMessage, onOpenSlicer }: { result: AiResult; onMessage: (m: string) => void; onOpenSlicer: () => void }) {
  return (
    <div className="ai-result">
      <div className="ai-result-title">{result.title}</div>
      {result.entries.map((e) => (
        <div key={e.id} className="ai-file">
          <button className="icon-btn" title="Listen" onClick={() => previewEntry(e.id).catch((err) => onMessage(String(err)))}>
            ▶
          </button>
          <span className="lib-name">{e.name}</span>
          <button
            className="btn small"
            title="Put it on a new pad"
            onClick={async () => {
              const id = store.addPad()
              if (!id) return onMessage(`The drum rack is full (${LIMITS.maxPads} pads)`)
              await samples.assignFile(id, await library.getFile(e.id))
              onMessage(`${e.name} is on a new pad`)
            }}
          >
            → Pad
          </button>
          <button
            className="btn small"
            title="Open in the slicer"
            onClick={async () => {
              const f = await library.getFile(e.id)
              await slicer.load(f.name, await f.arrayBuffer())
              onOpenSlicer()
            }}
          >
            → Slicer
          </button>
        </div>
      ))}
    </div>
  )
}

/**
 * Optional AI helpers from the local Python service: search samples by
 * description, split songs into stems, generate loops. Results land in the
 * library; nothing goes into the song unless the author puts it there.
 */
export function AiView({ onMessage, onOpenSlicer }: { onMessage: (m: string) => void; onOpenSlicer: () => void }) {
  const st = useSyncExternalStore(ai.subscribe, ai.getState)
  const bpm = useStoreBpm()
  const [url, setUrl] = useState(st.url)
  const [folder, setFolder] = useState(st.indexFolder)
  const [prompt, setPrompt] = useState('deep house drum loop, shuffled hats')
  const [bars, setBars] = useState(2)
  const [withKey, setWithKey] = useState(true)
  const [seed, setSeed] = useState(1)
  const [dropping, setDropping] = useState(false)
  const songInput = useRef<HTMLInputElement>(null)
  const h = st.health
  const ready = st.status === 'ready' && !!h?.ok

  const fail = (e: unknown) => onMessage(`AI: ${(e as Error).message}`)

  const separate = (f: File) => {
    if (!isAudio(f)) return onMessage(`"${f.name}" is not an audio file`)
    ai.separate(f)
      .then((r) => onMessage(`${r.title}: ${r.entries.length} stems in the library (AI stems)`))
      .catch(fail)
  }

  return (
    <div className="sampler ai-view">
      <section className="card">
        <div className="card-head">
          <span className="syn-title">AI service</span>
          <span className={`ai-pill ${st.status}${h && !h.ok ? ' broken' : ''}`}>
            {st.status === 'checking' ? 'checking…' : st.status === 'off' ? 'not running' : h?.ok ? 'ready' : 'no models'}
          </span>
          {h?.device && <span className="rack-hint">{h.device}</span>}
          {h?.fake && <span className="rack-hint">· fake models (testing)</span>}
        </div>
        <div className="slicer-tools">
          <label className="pr-field">
            Address
            <input className="lib-search ai-url" value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <button className="btn small" onClick={() => ai.setUrl(url.trim())}>
            Connect
          </button>
        </div>
        {st.status === 'off' && (
          <div className="ai-help">
            The AI helpers are optional; everything else works without them. To start the service (Python, see
            ai-service/README.md), run in a terminal:
            <pre>cd ai-service{'\n'}.venv\Scripts\python -m easymusic_ai</pre>
            Then press Connect.
          </div>
        )}
        {h && !h.ok && <div className="ai-error">The service runs but its models do not load: {h.error}</div>}
      </section>

      <section className={`card${ready ? '' : ' disabled'}`}>
        <div className="card-head">
          <span className="syn-title">Search samples by description</span>
          <span className="rack-hint">then use the AI button next to the search in the Library</span>
        </div>
        <div className="slicer-tools">
          <label className="pr-field ai-wide">
            Sample folder (full path)
            <input
              className="lib-search ai-path"
              placeholder="D:\Samples"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            />
          </label>
          <button
            className="btn primary"
            disabled={!ready || !folder.trim() || !!st.tasks.index}
            onClick={() =>
              ai
                .indexFolder(folder.trim())
                .then(() => onMessage('Sample folder indexed'))
                .catch(fail)
            }
          >
            Index
          </button>
          {h?.index && (
            <span className="rack-hint">
              {h.index.files} files indexed in {h.index.folder}
            </span>
          )}
        </div>
        <TaskLine task={st.tasks.index} />
        <div className="rack-hint">
          Pick the same folder as in the Library panel: then results are your library files. The first run listens to
          every file once; later runs only to new ones.
        </div>
      </section>

      <section
        className={`card${ready ? '' : ' disabled'}${dropping ? ' dropping' : ''}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setDropping(true)
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDropping(false)
          const f = e.dataTransfer.files[0]
          if (f && ready) separate(f)
        }}
      >
        <div className="card-head">
          <span className="syn-title">Split a song into stems</span>
          <span className="rack-hint">drums · bass · other · vocals — drop a file here</span>
          <button className="btn small" disabled={!ready || !!st.tasks.separate} onClick={() => songInput.current?.click()}>
            Choose file…
          </button>
          <input
            ref={songInput}
            type="file"
            accept="audio/*,.wav,.mp3,.flac"
            hidden
            onChange={(e) => {
              const f = e.currentTarget.files?.[0]
              if (f) separate(f)
              e.currentTarget.value = ''
            }}
          />
        </div>
        <TaskLine task={st.tasks.separate} />
      </section>

      <section className={`card${ready ? '' : ' disabled'}`}>
        <div className="card-head">
          <span className="syn-title">Generate a loop</span>
          <span className="rack-hint">a draft for you to slice, layer or throw away — it goes to the library</span>
        </div>
        <div className="slicer-tools">
          <input
            className="lib-search ai-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="What should it sound like?"
          />
          <div className="seg">
            {[1, 2, 4].map((b) => (
              <button key={b} className={`seg-btn${bars === b ? ' active' : ''}`} onClick={() => setBars(b)}>
                {b} bar{b > 1 ? 's' : ''}
              </button>
            ))}
          </div>
          <button
            className={`chip${withKey ? ' active' : ''}`}
            onClick={() => setWithKey(!withKey)}
            title="Add the song tempo and key to the description"
          >
            {Math.round(bpm)} BPM + key
          </button>
          <button
            className="btn primary"
            disabled={!ready || !prompt.trim() || !!st.tasks.generate}
            onClick={() => {
              const s = seed
              setSeed(s + 1)
              ai.generate(prompt.trim(), bars, s, withKey)
                .then((r) => onMessage(`Generated ${r.entries[0]?.name ?? 'a loop'} (in the library, AI loops)`))
                .catch(fail)
            }}
          >
            Generate
          </button>
        </div>
        <TaskLine task={st.tasks.generate} />
      </section>

      {st.results.map((r, i) => (
        <ResultCard key={i} result={r} onMessage={onMessage} onOpenSlicer={onOpenSlicer} />
      ))}
    </div>
  )
}

function useStoreBpm(): number {
  return useSyncExternalStore(store.subscribe, () => store.getState().song.bpm)
}
