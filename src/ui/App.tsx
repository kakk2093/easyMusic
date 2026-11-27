import { useCallback, useEffect, useRef, useState } from 'react'
import { store, transport } from '../state/app'
import { currentProjectName, saveSong } from '../state/projectActions'
import { LIMITS } from '../song/types'
import { useAppState } from './hooks'
import { PadStrip } from './PadStrip'
import { StepGrid } from './StepGrid'
import { TransportBar } from './TransportBar'

export function App() {
  const pads = useAppState((s) => s.song.pads)
  const pattern = useAppState((s) => s.song.patterns[0])
  const sampleStatus = useAppState((s) => s.samples)
  const [message, setMessage] = useState('Click the grid to place hits, press Space to play.')
  const [projectName, setProjectName] = useState<string | null>(null)
  const anySolo = pads.some((p) => p.solo)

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
      <main className="rack">
        <div className="rack-title">
          <span>Drum rack</span>
          <span className="rack-hint">drop a wav on a pad · click a pad to hear it</span>
        </div>
        <div className="rack-body">
          <div className="pad-column">
            <div className="pad-header">
              <span>Pad</span>
              <span className="pad-header-knobs">Vol · Pitch · Decay · Pan</span>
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
          {pattern && <StepGrid pads={pads} pattern={pattern} />}
        </div>
      </main>
      <footer className="status">
        <span>{message}</span>
        <span className="help">
          Grid: click = add/remove · drag sideways = paint · drag a hit up/down = velocity · right click = remove
        </span>
      </footer>
    </div>
  )
}
