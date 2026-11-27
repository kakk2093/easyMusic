import { useState } from 'react'
import { BASS_STYLES, generateBass, type BassStyle } from '../helpers/bass'
import { CHORD_RHYTHMS, generateChords, type ChordRhythm } from '../helpers/chords'
import { mergeNotes, mergeRow, summarize, type Draft } from '../helpers/draft'
import { GENRES, generateDrums, type GenreId } from '../helpers/drums'
import { padsByRole } from '../helpers/roles'
import { defaultProgression, PROGRESSIONS, progressionById } from '../helpers/theory'
import {
  DRUM_VARIATIONS,
  NOTE_VARIATIONS,
  varyDrums,
  varyNotes,
  type DrumVariation,
  type NoteVariation,
} from '../helpers/variations'
import { store } from '../state/app'
import { useAppState } from './hooks'
import { Knob } from './Knob'

type Tab = 'drums' | 'bass' | 'chords' | 'variation'
type Mode = 'add' | 'replace'

const fmtPct = (v: number) => `${Math.round(v * 100)}%`

/** The last request, so "Another" can roll it again with a new seed. */
type Request = (seed: number) => Draft | string

/** Song and edited pattern read at the moment a helper runs (not from an old render). */
const fresh = () => ({ song: store.getState().song, pattern: store.currentPattern(), draft: store.getState().draft })

/**
 * Helpers write drafts: proposals shown as outlines next to the author's
 * notes. Nothing changes until the author accepts — all, or hit by hit by
 * clicking the outlines.
 */
export function HelpersPanel({ onMessage, onSelectTrack }: { onMessage: (m: string) => void; onSelectTrack: (id: string) => void }) {
  const song = useAppState((s) => s.song)
  const pattern = useAppState((s) => s.song.patterns.find((p) => p.id === s.currentPatternId) ?? s.song.patterns[0])
  const draft = useAppState((s) => s.draft)
  const preview = useAppState((s) => s.draftPreview)
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<Tab>('drums')
  const [mode, setMode] = useState<Mode>('add')
  const [genre, setGenre] = useState<GenreId>('house')
  const [density, setDensity] = useState(0.5)
  const [fill, setFill] = useState(false)
  const [bassStyle, setBassStyle] = useState<BassStyle>('offbeat')
  const [progression, setProgression] = useState(defaultProgression(song.key))
  const [rhythm, setRhythm] = useState<ChordRhythm>('stabs')
  const [sevenths, setSevenths] = useState(false)
  /** Chosen track per helper ('' = not chosen: guess, or create one). */
  const [targets, setTargets] = useState<Record<'bass' | 'chords' | 'variation', string>>({ bass: '', chords: '', variation: '' })
  const [variation, setVariation] = useState<string>('humanize')
  const [amount, setAmount] = useState(0.5)
  const [seed, setSeed] = useState(1)
  const [request, setRequest] = useState<Request | null>(null)

  const tracks = song.tracks
  // Guess the track from its name unless the author picked one.
  const guess = (re: RegExp) => tracks.find((t) => re.test(t.name))?.id ?? ''
  const pickTrack = (kind: 'bass' | 'chords') => {
    const chosen = targets[kind]
    if (chosen === 'new' || tracks.some((t) => t.id === chosen)) return chosen === 'new' ? '' : chosen
    return kind === 'bass' ? guess(/bass|sub|808|reese|acid/i) : guess(/chord|stab|pad|key|piano|pluck|organ/i)
  }
  const bassTrack = pickTrack('bass')
  const chordTrack = pickTrack('chords')
  const target = targets.variation
  const trackId = tracks.some((t) => t.id === target) ? target : ''
  const setTarget = (kind: 'bass' | 'chords' | 'variation', id: string) => setTargets((t) => ({ ...t, [kind]: id }))

  const run = (req: Request, s = seed) => {
    const result = req(s)
    if (typeof result === 'string') return onMessage(result)
    store.setDraft(result)
    setRequest(() => req)
    setSeed(s)
    const n = summarize(store.currentPattern(), result)
    onMessage(`Draft "${result.label}": +${n.add} −${n.remove} ~${n.change}. Click outlines to take single notes, or Accept all.`)
  }

  const newTrack = (kind: 'bass' | 'chords', preset: string) => {
    const id = store.addTrack(preset)
    if (id) {
      setTarget(kind, id)
      onSelectTrack(id)
    }
    return id
  }

  const drumsRequest: Request = (s) => {
    const { song, pattern } = fresh()
    const g = generateDrums(genre, song.pads, pattern.length, { density, seed: s, fill })
    const steps =
      mode === 'add' ? Object.fromEntries(Object.entries(g.steps).map(([id, row]) => [id, mergeRow(pattern.steps[id] ?? [], row)])) : g.steps
    if (Object.keys(steps).length === 0) return 'No pads with known roles (kick, snare, hat…) in the rack'
    if (g.missing.length) onMessage(`No pad for: ${g.missing.join(', ')}`)
    return { label: `${GENRES[genre].label} drums`, patternId: pattern.id, steps, notes: {} }
  }

  const notesDraft = (label: string, id: string, generated: ReturnType<typeof generateBass>): Draft => {
    const { pattern } = fresh()
    return {
      label,
      patternId: pattern.id,
      steps: {},
      notes: { [id]: mode === 'add' ? mergeNotes(pattern.notes[id] ?? [], generated) : generated },
    }
  }

  const bassRequest: Request = (s) => {
    const id = bassTrack || newTrack('bass', 'House Bass')
    if (!id) return 'No room for a new synth track'
    const { song, pattern, draft } = fresh()
    const kickPad = padsByRole(song.pads).kick
    const kick = kickPad ? (draft?.patternId === pattern.id ? draft.steps[kickPad] : undefined) ?? pattern.steps[kickPad] : undefined
    const notes = generateBass(song.key, pattern.length, {
      style: bassStyle,
      degrees: progressionById(progression).degrees,
      density,
      seed: s,
      kick,
    })
    onSelectTrack(id)
    return notesDraft(BASS_STYLES[bassStyle], id, notes)
  }

  const chordsRequest: Request = (s) => {
    const id = chordTrack || newTrack('chords', 'Chord Stab')
    if (!id) return 'No room for a new synth track'
    const { song, pattern } = fresh()
    const notes = generateChords(song.key, pattern.length, {
      degrees: progressionById(progression).degrees,
      rhythm,
      size: sevenths ? 4 : 3,
      seed: s,
    })
    onSelectTrack(id)
    return notesDraft(`Chords ${progressionById(progression).label}`, id, notes)
  }

  const variationRequest: Request = (s) => {
    const { song, pattern } = fresh()
    if (!trackId) {
      const kind = (variation in DRUM_VARIATIONS ? variation : 'humanize') as DrumVariation
      return { label: DRUM_VARIATIONS[kind], patternId: pattern.id, steps: varyDrums(kind, pattern, song.pads, amount, s), notes: {} }
    }
    const kind = (variation in NOTE_VARIATIONS ? variation : 'humanize') as NoteVariation
    onSelectTrack(trackId)
    return {
      label: `${NOTE_VARIATIONS[kind]} · ${tracks.find((t) => t.id === trackId)?.name}`,
      patternId: pattern.id,
      steps: {},
      notes: { [trackId]: varyNotes(kind, pattern.notes[trackId] ?? [], song.key, pattern.length, amount, s) },
    }
  }

  const varTarget = trackId || 'drums'
  const varKinds = varTarget === 'drums' ? DRUM_VARIATIONS : NOTE_VARIATIONS
  const summary = draft ? summarize(song.patterns.find((p) => p.id === draft.patternId) ?? pattern, draft) : null
  const draftPattern = draft ? song.patterns.find((p) => p.id === draft.patternId) : null

  /** Track chooser; for bass / chords "a new track" creates one with a fitting preset on Draft. */
  const trackSelect = (kind: 'bass' | 'chords' | 'variation') => {
    const value = kind === 'variation' ? varTarget : (kind === 'bass' ? bassTrack : chordTrack) || 'new'
    return (
      <label className="pr-field">
        Track
        <select
          value={value}
          onChange={(e) => {
            setTarget(kind, e.target.value)
            if (e.target.value !== 'drums' && e.target.value !== 'new') onSelectTrack(e.target.value)
          }}
        >
          {kind === 'variation' && <option value="drums">Drums</option>}
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          {kind !== 'variation' && <option value="new">+ a new track</option>}
        </select>
      </label>
    )
  }

  const modeSwitch = (
    <div className="seg" title="Add: keep all your notes and only add. Replace: propose the whole part (your notes it drops are marked).">
      {(['add', 'replace'] as const).map((m) => (
        <button key={m} className={`seg-btn${mode === m ? ' active' : ''}`} onClick={() => setMode(m)}>
          {m === 'add' ? 'Add to mine' : 'Replace'}
        </button>
      ))}
    </div>
  )

  const progressionSelect = (
    <label className="pr-field" title="Chords of the pattern, spread evenly over its length">
      Chords
      <select value={progression} onChange={(e) => setProgression(e.target.value)}>
        {PROGRESSIONS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <section className="card helpers">
      <div className="card-head">
        <button className="collapse" onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} Helpers
        </button>
        <span className="rack-hint">drafts appear as outlines next to your notes — nothing changes until you accept</span>
      </div>

      {open && (
        <>
          <div className="helper-tabs seg">
            {(['drums', 'bass', 'chords', 'variation'] as const).map((t) => (
              <button key={t} className={`seg-btn${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
                {t === 'drums' ? 'Drums by genre' : t === 'bass' ? 'Bassline' : t === 'chords' ? 'Chords' : 'Variation'}
              </button>
            ))}
          </div>

          <div className="slicer-tools">
            {tab === 'drums' && (
              <>
                <div className="seg">
                  {(Object.keys(GENRES) as GenreId[]).map((g) => (
                    <button key={g} className={`seg-btn${genre === g ? ' active' : ''}`} onClick={() => setGenre(g)}>
                      {GENRES[g].label}
                    </button>
                  ))}
                </div>
                <Knob label="Density" value={density} min={0} max={1} defaultValue={0.5} format={fmtPct} onChange={setDensity} />
                <button className={`chip${fill ? ' active' : ''}`} onClick={() => setFill(!fill)} title="Roll in the last beat">
                  Fill
                </button>
                {modeSwitch}
                <button className="btn primary" onClick={() => run(drumsRequest)}>
                  Draft
                </button>
                <span className="slicer-info">
                  typical {GENRES[genre].bpm} BPM, swing {GENRES[genre].swing}%
                  <button
                    className="btn small"
                    onClick={() => {
                      store.setBpm(GENRES[genre].bpm)
                      store.setSwing(GENRES[genre].swing)
                    }}
                  >
                    Use
                  </button>
                </span>
              </>
            )}
            {tab === 'bass' && (
              <>
                {trackSelect('bass')}
                <label className="pr-field">
                  Style
                  <select value={bassStyle} onChange={(e) => setBassStyle(e.target.value as BassStyle)}>
                    {(Object.keys(BASS_STYLES) as BassStyle[]).map((s) => (
                      <option key={s} value={s}>
                        {BASS_STYLES[s]}
                      </option>
                    ))}
                  </select>
                </label>
                {progressionSelect}
                <Knob label="Busy" value={density} min={0} max={1} defaultValue={0.5} format={fmtPct} onChange={setDensity} />
                {modeSwitch}
                <button className="btn primary" onClick={() => run(bassRequest)}>
                  Draft
                </button>
              </>
            )}
            {tab === 'chords' && (
              <>
                {trackSelect('chords')}
                {progressionSelect}
                <label className="pr-field">
                  Rhythm
                  <select value={rhythm} onChange={(e) => setRhythm(e.target.value as ChordRhythm)}>
                    {(Object.keys(CHORD_RHYTHMS) as ChordRhythm[]).map((r) => (
                      <option key={r} value={r}>
                        {CHORD_RHYTHMS[r]}
                      </option>
                    ))}
                  </select>
                </label>
                <button className={`chip${sevenths ? ' active' : ''}`} onClick={() => setSevenths(!sevenths)} title="Seventh chords">
                  7ths
                </button>
                {modeSwitch}
                <button className="btn primary" onClick={() => run(chordsRequest)}>
                  Draft
                </button>
              </>
            )}
            {tab === 'variation' && (
              <>
                {trackSelect('variation')}
                <label className="pr-field">
                  How
                  <select value={variation in varKinds ? variation : 'humanize'} onChange={(e) => setVariation(e.target.value)}>
                    {Object.entries(varKinds).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <Knob label="Amount" value={amount} min={0} max={1} defaultValue={0.5} format={fmtPct} onChange={setAmount} />
                <button className="btn primary" onClick={() => run(variationRequest)}>
                  Draft
                </button>
              </>
            )}
          </div>
        </>
      )}

      {draft && summary && (
        <div className="draft-bar">
          <span className="draft-label">
            Draft: <b>{draft.label}</b>
            {draftPattern && draftPattern.id !== pattern.id && <> · for “{draftPattern.name}”</>}
          </span>
          <span className="draft-count add">+{summary.add}</span>
          <span className="draft-count remove">−{summary.remove}</span>
          <span className="draft-count change">~{summary.change}</span>
          <button
            className={`chip${preview ? ' active' : ''}`}
            onClick={() => store.setDraftPreview(!preview)}
            title="Play the pattern as if the draft were accepted"
          >
            {preview ? '● Hearing draft' : 'Listen with draft'}
          </button>
          {request && (
            <button className="btn small" onClick={() => run(request, seed + 1)} title="Roll the same helper again">
              Another
            </button>
          )}
          <button
            className="btn small primary"
            onClick={() => {
              store.acceptDraft()
              onMessage('Draft accepted')
            }}
          >
            Accept all
          </button>
          <button className="btn small" onClick={() => store.setDraft(null)}>
            Discard
          </button>
        </div>
      )}
    </section>
  )
}
