import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ai, store, transport } from '../state/app'
import { currentProjectName, saveSong } from '../state/projectActions'
import { LIMITS } from '../song/types'
import { useAppState } from './hooks'
import { AiView } from './AiView'
import { ArrangementView } from './ArrangementView'
import { LibraryPanel } from './LibraryPanel'
import { SamplerView } from './SamplerView'
import { MixerView } from './MixerView'
import { HelpersPanel } from './HelpersPanel'
import { PatternBar } from './PatternBar'
import { PadStrip } from './PadStrip'
import { PianoRoll } from './PianoRoll'
import { StepGrid } from './StepGrid'
import { SynthPanel } from './SynthPanel'
import { SynthTracks } from './SynthTracks'
import { TransportBar } from './TransportBar'

export function App() {
  const pads = useAppState((s) => s.song.pads)
  const pattern = useAppState((s) => s.song.patterns.find((p) => p.id === s.currentPatternId) ?? s.song.patterns[0])
  const sampleStatus = useAppState((s) => s.samples)
  const tracks = useAppState((s) => s.song.tracks)
  const songKey = useAppState((s) => s.song.key)
  const draft = useAppState((s) => s.draft)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drumsOpen, setDrumsOpen] = useState(true)
  const [view, setView] = useState<'pattern' | 'song' | 'mixer' | 'sampler' | 'ai'>('pattern')
  const aiStatus = useSyncExternalStore(ai.subscribe, () => ai.getState().status)
  const [libraryOpen, setLibraryOpen] = useState(true)
  const selected = tracks.find((t) => t.id === selectedId) ?? tracks[0] ?? null
  const [message, setMessage] = useState('Click the grid to place hits, press Space to play.')
  const [projectName, setProjectName] = useState<string | null>(null)
  const anySolo = pads.some((p) => p.solo) || tracks.some((t) => t.solo)

  const onMessage = useCallback((msg: string) => setMessage(msg), [])
  const onProjectChange = useCallback(() => setProjectName(currentProjectName()), [])

  // Keyboard: Space = play/stop, Ctrl+S = save.
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    keyHandler.current = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return
      if (e.code === 'Space') {
        e.preventDefault()
        transport.toggle()
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault()
        saveSong(false)
          .then((msg) => {
            onMessage(msg)
            onProjectChange()
          })
          .catch((err: unknown) => {
            if (!(err instanceof DOMException && err.name === 'AbortError')) onMessage(`Error: ${(err as Error).message}`)
          })
      }
    }
  })
  useEffect(() => {
    const fn = (e: KeyboardEvent) => keyHandler.current(e)
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [])

  // Stop dropped files from navigating away when they miss a pad.
  useEffect(() => {
    const prevent = (e: DragEvent) => e.preventDefault()
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', prevent)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', prevent)
    }
  }, [])

  return (
    <div className="app">
      <TransportBar onMessage={onMessage} projectName={projectName} onProjectChange={onProjectChange} />
      <nav className="tabs">
        <button className={`tab${view === 'pattern' ? ' active' : ''}`} onClick={() => setView('pattern')}>
          Pattern
        </button>
        <button className={`tab${view === 'song' ? ' active' : ''}`} onClick={() => setView('song')}>
          Song
        </button>
        <button className={`tab${view === 'mixer' ? ' active' : ''}`} onClick={() => setView('mixer')}>
          Mixer
        </button>
        <button className={`tab${view === 'sampler' ? ' active' : ''}`} onClick={() => setView('sampler')}>
          Sampler
        </button>
        <button className={`tab${view === 'ai' ? ' active' : ''}`} onClick={() => setView('ai')} title="Optional AI helpers">
          AI <span className={`ai-dot ${aiStatus}`} />
        </button>
        <button
          className={`tab tab-right${libraryOpen ? ' active' : ''}`}
          onClick={() => setLibraryOpen(!libraryOpen)}
          title="Show / hide the sample library"
        >
          Library
        </button>
      </nav>
      <div className="workspace">
      {libraryOpen && <LibraryPanel onMessage={onMessage} onOpenSlicer={() => setView('sampler')} />}
      {view === 'ai' ? (
        <main className="rack">
          <AiView onMessage={onMessage} onOpenSlicer={() => setView('sampler')} />
        </main>
      ) : view === 'sampler' ? (
        <main className="rack">
          <SamplerView onMessage={onMessage} />
        </main>
      ) : view === 'mixer' ? (
        <main className="rack">
          <MixerView />
        </main>
      ) : view === 'song' ? (
        <main className="rack">
          <ArrangementView onOpenPattern={() => setView('pattern')} />
        </main>
      ) : (
      <main className="rack">
        <PatternBar />
        <HelpersPanel onMessage={onMessage} onSelectTrack={setSelectedId} />
        <div className="rack-title">
          <button className="collapse" onClick={() => setDrumsOpen(!drumsOpen)} title="Show / hide">
            {drumsOpen ? '▾' : '▸'} Drum rack
          </button>
          <span className="rack-hint">drop a wav on a pad · click a pad to hear it</span>
          <button className="btn small" title="Remove all drum hits" onClick={() => store.clearDrums()}>
            Clear drums
          </button>
        </div>
        {drumsOpen && (
        <div className="rack-body">
          <div className="pad-column">
            <div className="pad-header">
              <span>Pad</span>
              <span className="pad-header-knobs">Vol · Pitch · Decay · Pan · Sends</span>
            </div>
            {pads.map((pad, i) => (
              <PadStrip
                key={pad.id}
                pad={pad}
                index={i}
                status={sampleStatus[pad.id]}
                anySolo={anySolo}
                onMessage={onMessage}
              />
            ))}
            <button
              className="add-pad"
              disabled={pads.length >= LIMITS.maxPads}
              onClick={() => store.addPad()}
              title={`Add an empty pad (up to ${LIMITS.maxPads})`}
            >
              + Add pad
            </button>
          </div>
          {pattern && (
            <StepGrid pads={pads} pattern={pattern} draft={draft?.patternId === pattern.id ? draft.steps : undefined} />
          )}
        </div>
        )}

        <div className="rack-title synth-title">
          <span>Synths</span>
          <span className="rack-hint">click a track to edit its notes and sound</span>
        </div>
        <div className="synth-area">
          <SynthTracks
            tracks={tracks}
            notes={pattern?.notes ?? {}}
            length={pattern?.length ?? 16}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
          />
          {selected && pattern ? (
            <div className="synth-editor">
              <PianoRoll
                track={selected}
                pattern={pattern}
                songKey={songKey}
                draft={draft?.patternId === pattern.id ? draft.notes[selected.id] : undefined}
              />
              <SynthPanel track={selected} />
            </div>
          ) : (
            <div className="synth-empty">Add a synth track to write melodies, basslines and chords.</div>
          )}
        </div>
      </main>
      )}
      </div>
      <footer className="status">
        <span>{message}</span>
        <span className="help">
          Click = add/remove · drag = paint / move · drag up/down = velocity · drag a note edge = length · right click = remove
        </span>
      </footer>
    </div>
  )
}
