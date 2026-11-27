# easyMusic — notes for Claude sessions

Hobby app for composing sample-based electronic music (house, techno,
breakbeat/DnB, trap). Standalone project, unrelated to the author's other work.

**Talk to the author in Russian. Code comments, identifiers and commit messages in English.**

## Author's decisions (do not re-litigate)

- **Control first.** The human makes the music; the program only helps. Helpers
  (step 6) produce drafts *next to* the author's notes, never overwrite them.
- **Mouse only.** No MIDI keyboard. Every control must be comfortable with a
  mouse: drag up/down on knobs and numbers, wheel, double-click to reset or type,
  right-click to remove. No feature may require a keyboard (shortcuts are extras).
- **Electronic music on samples** — drum racks, slicing, resampling come first.
- **AI is optional and later**, as a separate Python service (laptop RTX 3050,
  4 GB VRAM — keep models small). The app must work fully without it.

## Stack

- Vite + TypeScript + React 19, ESLint (flat config, typescript-eslint), vitest.
- TypeScript is pinned to `~6.0` because typescript-eslint does not support TS 7 yet.
- Audio: Web Audio API. Later AudioWorklet for synths/effects, then Tauri wrapper.
- No state library: a tiny store in `src/state/store.ts` + `useSyncExternalStore`.

## Commands

```sh
npm run dev     # dev server, http://localhost:5173
# AI service (optional): cd ai-service; .venv\Scripts\python -m easymusic_ai
npm run check   # tsc -b && eslint . && vitest run — run before every commit
npm test        # vitest only
npm run build
```

## Structure

```
src/
  audio/            # sound core, NO React imports here
    scheduler.ts    # lookahead step scheduler, pure TS, injected clock/timer
    scheduler.test.ts  # proves no drift / no skipped steps / tempo changes
    timer.ts        # Web Worker tick (not throttled in background tabs)
    engine.ts       # AudioContext, master bus + limiter, pad buffers, playVoice()
    transport.ts    # play/stop/bpm, reads the song at schedule time, playhead
    drumSynth.ts    # built-in drums rendered into Float32Arrays (seeded noise)
    synthParams.ts  # synth parameter types, limits, built-in presets, sanitizer
    synth.ts        # SynthTrackNode: poly/mono subtractive synth from native nodes
    envelope.ts     # ADSR scheduling with exact release start (+ tests)
    mixTypes.ts     # effect / send / sidechain / return data, limits, sanitizer, swing math
    effects.ts      # insert effect units (EQ, filter, compressor, distortion) + FxChain
    mixer.ts        # ChannelStrip, ReverbReturn, DelayReturn, Mixer (meters, ducking)
    wav.ts          # 24-bit WAV encoder + peak (+ tests)
    onsets.ts       # transient detection, equal slices, bars/tempo estimate (+ tests)
  music/
    scale.ts        # note names, scales, inScale / snapToScale, midiToFreq (+ tests)
  helpers/          # step 6: pure, seeded, deterministic generators (+ helpers.test.ts)
    random.ts       # seeded RNG
    roles.ts        # pad role (kick, snare, hat…) from built-in id or name
    theory.ts       # diatonic degrees, progressions, chord voicing, chordAt
    drums.ts, bass.ts, chords.ts, variations.ts  # generators -> proposed rows / notes
    draft.ts        # Draft type, diffs (add / remove / change), merge, applyDraft
  song/             # song model and files, no React
    types.ts        # Song / Pad / SynthTrack / Pattern / Note, value limits
    defaults.ts     # default song (8 built-in pads + groove + offbeat bass)
    serialize.ts    # song.json write/parse/validate (+ tests)
    arrangement.ts  # timeline math: songEnd, playRange, slicesAt (+ tests)
    playback.ts     # playStep(): what sounds at one step — shared by transport and render
    mixParams.ts    # song -> MixParams for the engine
    render.ts       # offline render: renderSteps, Song -> WAV, pattern resample, isolate()
    project.ts      # project folder I/O (File System Access API + fallbacks)
  state/
    store.ts        # immutable app store (song, sample status, master volume)
    app.ts          # singletons: engine, store, samples, transport (+ window.__easyMusic in dev)
    samples.ts      # decode/assign samples to pads, keeps original bytes for saving
    projectActions.ts  # New / Open / Save / Export used by the UI
    library.ts      # sample library: folder scan (handle kept in IndexedDB), added files
    slicer.ts       # slicer state: source, markers, auto-detect, slices -> pads + pattern
    ai.ts           # AI service connection, index / search / separate / generate -> library
  ui/               # React components + styles.css (dark DAW theme)
    MixerView.tsx   # mixer tab: strips, FX slots, returns; FxEditor.tsx edits one effect
    ArrangementView.tsx  # Song tab: timeline, clips, loop region; PatternBar.tsx chooses patterns
    LibraryPanel.tsx     # sample browser sidebar (drag source, LIBRARY_DRAG_TYPE)
    SamplerView.tsx, Waveform.tsx  # Sampler tab: slicer with markers, resample
    HelpersPanel.tsx     # helpers UI + draft bar; ghosts drawn in StepGrid / PianoRoll
    AiView.tsx           # AI tab (connection, index folder, stems, loop generator)
  ai/client.ts      # fetch client for the AI service (soft failures, job polling)
    Fader.tsx, faderScale.ts, meters.ts  # fader taper, rAF meter loop writing to the DOM
docs/song-format.md # song.json format — update it whenever the format changes
docs/guide.md       # user guide (Russian) — update when UI behaviour changes
docs/architecture.md # architecture overview (Russian) for developers
ai-service/         # step 7: optional local Python service (FastAPI), see its README
  easymusic_ai/     # server.py (API), jobs.py (one worker), search.py (CLAP index),
                    # backends/real.py (CLAP, Demucs, MusicGen; GpuSlot), backends/fake.py
  tests/            # pytest on fake models: `.venv\Scripts\python -m pytest`
```

## Architecture rules

- Timing never depends on React or rendering. The scheduler computes step times
  from an anchor (`anchorTime + n * stepDuration`), never by accumulating;
  keep it that way (swing/groove later = per-step offset on top of the grid).
- The transport reads `store.getState().song` inside the step callback, so edits
  while playing are heard on the next pass. Do not copy song data into audio objects.
- The playhead shown is the step being *heard* (`currentTime - outputLatency`).
- A song is a folder: `song.json` (all text) + `samples/` + `presets/`.
  Sample paths in json are relative; `..` and absolute paths are rejected.
- Bump `version` in `song/types.ts` for incompatible format changes and add a
  migration in `parseSong`; update `docs/song-format.md`. Current: v5 (v1–v4 still open).
- Synth voices are native Web Audio nodes, one fresh chain per note, scheduled
  ahead with known note-off time. Envelopes never use `cancelAndHoldAtTime`
  (no Firefox); the release start value is computed analytically in `envelope.ts`.
  Parameter changes apply to the next note (not to notes already sounding).
  AudioWorklet is planned for later effects / heavier synths.
- Notes are positioned in whole steps (1/16). Pads and synth tracks share one id
  space (`id` keys in `patterns[].steps` / `notes` must be unambiguous).
- Piano roll: song-wide key (`song.key`); "Snap to key" and "Key only" are view
  helpers and never rewrite existing notes — the author decides.
- Web Audio rule learned the hard way: call `source.start()` before `source.stop()`.
- Mixer signal flow per channel: inserts -> sidechain duck gain -> fader -> pan
  -> post-fader sends + master. Pads -> per-pad send gains (pre drum bus) + drum bus.
  `state/app.ts#mixParamsFor` turns the song into `MixParams`; `engine.setMix` is
  idempotent and runs on any mixer / track / pad change. FxChain rewires only when
  the list of active effects changes; knob moves just update params.
- Sidechain = scheduled gain envelope on the duck node at each trigger-pad hit
  (sample-accurate, no audio-rate detector). Stop calls `mixer.resetDucks()`.
- Patterns: the store keeps `currentPatternId` (edited pattern, not saved) and
  `playMode` ('pattern' | 'song', not saved). All step/note edits go to the
  current pattern. Pattern mode loops it; Song mode plays `playRange(song)` and
  asks `slicesAt(song, step)` which clips sound. The scheduler loop length is
  refreshed from `Transport.loopLength` whenever mode / pattern / timeline change.
- Live playback and WAV export share `playStep` + `mixParamsFor`; the engine runs
  on any BaseAudioContext. Render adds 0.1 s pre-roll (cut from the file) so
  mixer params settle, and a 3 s tail.
- Slices are pads with `region` (seconds) sharing one decoded AudioBuffer and one
  samples/ file. `playVoice` plays `start(t, offset, duration)` with 2 ms fade-in /
  4 ms fade-out at cut edges. Auto-detect only suggests markers; the author edits them.
- Library files are never referenced by songs: using one copies it into the project
  (`samples.assignFile`). Drag payload: `{kind:'file', id} | {kind:'builtin', name}`.
  Synthetic DragEvents are needed to test drag & drop (automated mouse does not
  start HTML5 drags).
- Resample renders exactly one pattern pass (`renderPattern`, no tail) through the
  full mix; `isolate()` mutes everything except the chosen source.
- Helpers never edit the song directly. They produce a `Draft` (proposed full
  rows / note lists for one pattern) stored in `AppState.draft` (not saved).
  Accept all = `applyDraft`; clicking an outline takes one hit / note. "Add to
  mine" merges (author's notes always kept); "Replace" proposes the whole part and
  the diff marks what it would remove. "Listen with draft" makes the transport play
  `store.previewPattern()`; the real song is untouched. Generators are pure and
  seeded: same settings + seed = same draft; "Another" = seed + 1.
- AI service (step 7) is optional: the app must never require it. It binds to
  127.0.0.1:8765, CORS allows only local app origins. One job at a time; `GpuSlot`
  keeps a single model in the 4 GB VRAM (loading another unloads the previous).
  Results go to the library ("AI stems", "AI loops"), never straight into the song.
  `EASYMUSIC_AI_FAKE=1` runs numpy stand-ins (tests, UI checks without a GPU).
  Nothing goes to the user profile on C: — model weights live in ai-service/models
  (`use_local_model_dirs()` sets HF_HOME / TORCH_HOME before torch is imported),
  service data in ai-service/cache, pip cache in ai-service/.pip-cache (.venv/pip.ini).
  Keep it that way: the author wants the system drive clean.
  Torch is installed from the cu126 index; demucs with `--no-deps` (its torchaudio
  pin is too old; audio I/O is done with soundfile). Verified with torch 2.14 +
  transformers 5.24: `get_*_features` return output objects (handled in `_norm`);
  models load with `local_files_only=True` first so they work offline once cached.
  Smoke numbers on the RTX 3050: CLAP 0.7 GB, Demucs 3-min song 10 s / 0.54 GB,
  MusicGen 2-bar loop ~15 s / 1.3 GB.
- Swing lives in the scheduler: odd steps get `swing * stepDuration` added to their
  time; the grid anchor is untouched. `transport.log[].time` includes swing.
- Reverb IR is generated (seeded noise, exp decay) and normalized to unit energy
  by hand (`disableNormalization: true`); rebuilt debounced when decay changes.

## Debugging in the browser (dev only)

`window.__easyMusic` exposes `{ engine, store, samples, transport }`.
`transport.log` holds the last scheduled steps (`absStep`, `time`, `scheduledAt`)
— use it to check timing: every `time` must equal `t0 + absStep * stepDuration`
(+ `swingFraction * stepDuration` on odd steps) and `scheduledAt < time`.
`engine.mixer.meters()` gives peak dBFS per channel.

## Roadmap

1. Transport + step grid + drum rack — done.
2. Synth + piano roll snapped to a scale — done.
3. Mixer, effects, sidechain, swing — done.
4. Pattern arrangement on a timeline, WAV export — done.
5. Slicer, resample, sample library — done.
6. Helpers (genre drums, bass, chords, variations) — drafts beside the author's notes — done.
7. Optional Python AI service: CLAP sample search, Demucs stem separation, loop generation — done.
