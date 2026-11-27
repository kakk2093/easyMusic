import {
  SWING_LIMITS,
  sanitizeDelay,
  sanitizeEffects,
  sanitizeReverb,
  sanitizeSends,
  sanitizeSidechain,
} from '../audio/mixTypes'
import { sanitizeSynthParams } from '../audio/synthParams'
import { defaultMixer } from './defaults'
import { isNoteName, isScaleName, type SongKey } from '../music/scale'
import {
  LIMITS,
  SONG_FORMAT,
  SONG_VERSION,
  type Note,
  type Pad,
  type Pattern,
  type SampleRef,
  type Arrangement,
  type Clip,
  type MixerState,
  type Song,
  type SynthTrack,
} from './types'

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const round = (v: number, digits: number) => {
  const k = 10 ** digits
  return Math.round(v * k) / k
}

/** Small object with only primitive values, as pretty-printed by JSON.stringify. */
const FLAT_OBJECT = /\{\n((?:[ \t]*"[^"\\\n]*": (?:"[^"\\\n]*"|-?[\d.eE+-]+|true|false|null),?\n){1,8})[ \t]*\}/g

/**
 * Serialize a song to pretty, diff-friendly JSON: one line per step row,
 * per note and per small settings object.
 */
export function songToJson(song: Song): string {
  const json = JSON.stringify(normalizeSong(song), null, 2)
  return (
    json
      // Plain number arrays (step rows) on a single line.
      .replace(/\[\s*(-?[\d.]+(?:,\s*-?[\d.]+)*)\s*\]/g, (_m, inner: string) => `[${inner.split(/,\s*/).join(', ')}]`)
      // Small flat objects (notes, envelopes, samples, key) on a single line.
      .replace(FLAT_OBJECT, (_m, body: string) => `{ ${body.trim().split(/,?\n\s*/).join(', ')} }`) + '\n'
  )
}

export class SongParseError extends Error {}

function fail(msg: string): never {
  throw new SongParseError(msg)
}

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback
}

/** Only relative paths inside the project folder are allowed. */
export function isSafeRelativePath(path: string): boolean {
  if (!path || path.startsWith('/') || path.startsWith('\\') || /^[a-zA-Z]:/.test(path)) return false
  return !path.split(/[/\\]/).some((part) => part === '..')
}

function parseSample(v: unknown, where: string): SampleRef {
  if (v === null || v === undefined) return null
  if (typeof v !== 'object') fail(`${where}: "sample" must be an object or null`)
  const o = v as Record<string, unknown>
  if (typeof o.builtin === 'string') return { builtin: o.builtin }
  if (typeof o.file === 'string') {
    if (!isSafeRelativePath(o.file)) fail(`${where}: sample path "${o.file}" must be relative to the project folder`)
    return { file: o.file.replace(/\\/g, '/') }
  }
  if (typeof o.url === 'string') return { url: o.url }
  fail(`${where}: "sample" needs one of "builtin", "file" or "url"`)
}

function requireId(o: Record<string, unknown>, where: string): string {
  if (typeof o.id !== 'string' || !o.id) fail(`${where}: "id" must be a non-empty string`)
  return o.id
}

function parsePad(v: unknown, index: number): Pad {
  const where = `pads[${index}]`
  if (!v || typeof v !== 'object') fail(`${where} must be an object`)
  const o = v as Record<string, unknown>
  const id = requireId(o, where)
  return {
    id,
    name: typeof o.name === 'string' ? o.name : id,
    sample: parseSample(o.sample, where),
    volume: num(o.volume, 0, LIMITS.volume.min, LIMITS.volume.max),
    pitch: num(o.pitch, 0, LIMITS.pitch.min, LIMITS.pitch.max),
    decay: num(o.decay, LIMITS.decay.max, LIMITS.decay.min, LIMITS.decay.max),
    pan: num(o.pan, 0, LIMITS.pan.min, LIMITS.pan.max),
    mute: o.mute === true,
    solo: o.solo === true,
    sends: sanitizeSends(o.sends),
    region: parseRegion(o.region),
  }
}

/** Part of a sample in seconds; anything invalid means the whole sample. */
function parseRegion(v: unknown): Pad['region'] {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.start !== 'number' || typeof o.end !== 'number') return null
  const start = Math.max(0, o.start)
  return Number.isFinite(start) && Number.isFinite(o.end) && o.end > start ? { start, end: o.end } : null
}

function parseTrack(v: unknown, index: number): SynthTrack {
  const where = `tracks[${index}]`
  if (!v || typeof v !== 'object') fail(`${where} must be an object`)
  const o = v as Record<string, unknown>
  const id = requireId(o, where)
  return {
    id,
    name: typeof o.name === 'string' ? o.name : id,
    synth: sanitizeSynthParams(o.synth),
    volume: num(o.volume, -6, LIMITS.volume.min, LIMITS.volume.max),
    pan: num(o.pan, 0, LIMITS.pan.min, LIMITS.pan.max),
    mute: o.mute === true,
    solo: o.solo === true,
    fx: sanitizeEffects(o.fx),
    sends: sanitizeSends(o.sends),
    sidechain: sanitizeSidechain(o.sidechain),
  }
}

function parseNotes(v: unknown, length: number): Note[] {
  if (!Array.isArray(v)) return []
  const out: Note[] = []
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') continue
    const o = raw as Record<string, unknown>
    if (typeof o.start !== 'number' || typeof o.pitch !== 'number') continue
    const start = Math.round(clamp(o.start, 0, length - 1))
    out.push({
      start,
      length: Math.round(num(o.length, 1, 1, length - start)),
      pitch: Math.round(clamp(o.pitch, LIMITS.midi.min, LIMITS.midi.max)),
      velocity: num(o.velocity, 0.8, 0.01, 1),
    })
  }
  return out
}

function parsePattern(v: unknown, index: number, padIds: string[], trackIds: string[]): Pattern {
  const where = `patterns[${index}]`
  if (!v || typeof v !== 'object') fail(`${where} must be an object`)
  const o = v as Record<string, unknown>
  const length =
    typeof o.length === 'number' && Number.isInteger(o.length) && o.length > 0 && o.length <= LIMITS.maxPatternLength
      ? o.length
      : 16
  const rawSteps = o.steps && typeof o.steps === 'object' ? (o.steps as Record<string, unknown>) : {}
  const steps: Record<string, number[]> = {}
  for (const id of padIds) {
    const row = Array.isArray(rawSteps[id]) ? (rawSteps[id] as unknown[]) : []
    steps[id] = Array.from({ length }, (_, i) => num(row[i], 0, 0, 1))
  }
  const rawNotes = o.notes && typeof o.notes === 'object' ? (o.notes as Record<string, unknown>) : {}
  const notes: Record<string, Note[]> = {}
  for (const id of trackIds) notes[id] = parseNotes(rawNotes[id], length)
  return {
    id: typeof o.id === 'string' ? o.id : `pattern${index + 1}`,
    name: typeof o.name === 'string' ? o.name : `Pattern ${index + 1}`,
    length,
    steps,
    notes,
  }
}

/** Mixer section; files older than v3 get a neutral mixer with the kick as sidechain trigger. */
function parseMixer(v: unknown, padIds: string[]): MixerState {
  const fallbackSource = padIds.includes('kick') ? 'kick' : null
  if (!v || typeof v !== 'object') return defaultMixer(fallbackSource)
  const o = v as Record<string, unknown>
  const d = defaultMixer(fallbackSource)
  const sub = (x: unknown) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {})
  const drums = sub(o.drums)
  const master = sub(o.master)
  const vol = (x: unknown, fallback: number) => num(x, fallback, LIMITS.volume.min, LIMITS.volume.max)
  const source = o.sidechainSource
  return {
    drums: {
      volume: vol(drums.volume, d.drums.volume),
      pan: num(drums.pan, 0, LIMITS.pan.min, LIMITS.pan.max),
      mute: drums.mute === true,
      fx: sanitizeEffects(drums.fx),
      sidechain: sanitizeSidechain(drums.sidechain),
    },
    master: { volume: vol(master.volume, d.master.volume), fx: sanitizeEffects(master.fx) },
    reverb: { ...sanitizeReverb(o.reverb, LIMITS.volume), mute: sub(o.reverb).mute === true },
    delay: { ...sanitizeDelay(o.delay, LIMITS.volume), mute: sub(o.delay).mute === true },
    sidechainSource: typeof source === 'string' && padIds.includes(source) ? source : null,
  }
}

/**
 * Timeline. Clips must point at existing patterns. Files older than v4 have
 * no timeline: they get the first pattern repeated over four bars.
 */
function parseArrangement(v: unknown, patterns: Pattern[]): Arrangement {
  const ids = new Set(patterns.map((p) => p.id))
  if (!v || typeof v !== 'object') {
    const first = patterns[0]
    return {
      clips: first ? [{ id: 'clip1', pattern: first.id, lane: 0, start: 0, length: Math.max(64, first.length) }] : [],
      loop: null,
    }
  }
  const o = v as Record<string, unknown>
  const clips: Clip[] = []
  const clipIds = new Set<string>()
  const max = LIMITS.maxSongSteps
  for (const raw of Array.isArray(o.clips) ? o.clips.slice(0, LIMITS.maxClips) : []) {
    if (!raw || typeof raw !== 'object') continue
    const c = raw as Record<string, unknown>
    if (typeof c.pattern !== 'string' || !ids.has(c.pattern) || typeof c.start !== 'number') continue
    let id = typeof c.id === 'string' && c.id ? c.id : `clip${clips.length + 1}`
    while (clipIds.has(id)) id = `${id}_`
    clipIds.add(id)
    const start = Math.round(clamp(c.start, 0, max - 1))
    const patternLength = patterns.find((p) => p.id === c.pattern)!.length
    clips.push({
      id,
      pattern: c.pattern,
      lane: Math.round(num(c.lane, 0, 0, LIMITS.lanes - 1)),
      start,
      length: Math.round(num(c.length, patternLength, 1, max - start)),
    })
  }
  let loop: Arrangement['loop'] = null
  if (o.loop && typeof o.loop === 'object') {
    const l = o.loop as Record<string, unknown>
    const start = Math.round(num(l.start, 0, 0, max))
    const end = Math.round(num(l.end, 0, 0, max))
    if (end > start) loop = { start, end }
  }
  return { clips, loop }
}

function parseKey(v: unknown): SongKey {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  return {
    root: isNoteName(o.root) ? o.root : 'A',
    scale: isScaleName(o.scale) ? o.scale : 'minor',
  }
}

/**
 * Parse and validate song.json text. Throws SongParseError with a readable message.
 * Reads every version up to SONG_VERSION (v1 had no key, tracks or notes; v2 no mixer or swing; v3 no timeline; v4 no slice regions).
 */
export function parseSong(text: string): Song {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (e) {
    fail(`song.json is not valid JSON: ${(e as Error).message}`)
  }
  if (!data || typeof data !== 'object') fail('song.json must contain an object')
  const o = data as Record<string, unknown>
  if (o.format !== SONG_FORMAT) fail(`Not an easyMusic song (expected "format": "${SONG_FORMAT}")`)
  if (typeof o.version !== 'number' || o.version > SONG_VERSION) {
    fail(`Unsupported song version ${String(o.version)} (this app reads up to ${SONG_VERSION})`)
  }
  if (!Array.isArray(o.pads)) fail('"pads" must be an array')
  const pads = o.pads.slice(0, LIMITS.maxPads).map(parsePad)
  const tracks = (Array.isArray(o.tracks) ? o.tracks : []).slice(0, LIMITS.maxTracks).map(parseTrack)
  const ids = new Set<string>()
  for (const item of [...pads, ...tracks]) {
    if (ids.has(item.id)) fail(`Duplicate pad/track id "${item.id}"`)
    ids.add(item.id)
  }
  const padIds = pads.map((p) => p.id)
  const trackIds = tracks.map((t) => t.id)
  const rawPatterns: unknown[] = Array.isArray(o.patterns) && o.patterns.length > 0 ? o.patterns : [{}]
  const patterns = rawPatterns.slice(0, LIMITS.maxPatterns).map((p, i) => parsePattern(p, i, padIds, trackIds))
  const patternIds = new Set<string>()
  for (const p of patterns) {
    if (patternIds.has(p.id)) fail(`Duplicate pattern id "${p.id}"`)
    patternIds.add(p.id)
  }
  return {
    format: SONG_FORMAT,
    version: SONG_VERSION,
    bpm: num(o.bpm, 120, LIMITS.bpm.min, LIMITS.bpm.max),
    swing: num(o.swing, 50, SWING_LIMITS.min, SWING_LIMITS.max),
    key: parseKey(o.key),
    pads,
    tracks,
    mixer: parseMixer(o.mixer, padIds),
    patterns,
    arrangement: parseArrangement(o.arrangement, patterns),
  }
}

/** Deep copy with every number rounded to 3 decimals (keeps the file short). */
function roundDeep<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'number') return round(v, 3)
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    return v
  }
  return walk(value) as T
}

const byTimeThenPitch = (a: Note, b: Note) => a.start - b.start || a.pitch - b.pitch

/** Copy with rounded numbers, sorted notes and a fixed key order, so files diff nicely. */
export function normalizeSong(song: Song): Song {
  return {
    format: SONG_FORMAT,
    version: SONG_VERSION,
    bpm: round(song.bpm, 2),
    swing: round(song.swing, 1),
    key: { root: song.key.root, scale: song.key.scale },
    pads: song.pads.map((p) => ({
      id: p.id,
      name: p.name,
      sample: p.sample,
      volume: round(p.volume, 1),
      pitch: round(p.pitch, 2),
      decay: round(p.decay, 3),
      pan: round(p.pan, 2),
      mute: p.mute,
      solo: p.solo,
      sends: roundDeep(p.sends),
      region: p.region ? { start: round(p.region.start, 5), end: round(p.region.end, 5) } : null,
    })),
    tracks: song.tracks.map((t) => ({
      id: t.id,
      name: t.name,
      volume: round(t.volume, 1),
      pan: round(t.pan, 2),
      mute: t.mute,
      solo: t.solo,
      sends: roundDeep(t.sends),
      sidechain: roundDeep(t.sidechain),
      fx: roundDeep(t.fx),
      synth: roundDeep(t.synth),
    })),
    mixer: roundDeep({
      drums: song.mixer.drums,
      master: song.mixer.master,
      reverb: song.mixer.reverb,
      delay: song.mixer.delay,
      sidechainSource: song.mixer.sidechainSource,
    }),
    patterns: song.patterns.map((pt) => ({
      id: pt.id,
      name: pt.name,
      length: pt.length,
      steps: Object.fromEntries(
        song.pads.map((p) => [p.id, Array.from({ length: pt.length }, (_, i) => round(pt.steps[p.id]?.[i] ?? 0, 2))]),
      ),
      notes: Object.fromEntries(
        song.tracks.map((t) => [
          t.id,
          [...(pt.notes[t.id] ?? [])].sort(byTimeThenPitch).map((n) => ({
            start: n.start,
            length: n.length,
            pitch: n.pitch,
            velocity: round(n.velocity, 2),
          })),
        ]),
      ),
    })),
    arrangement: {
      clips: [...song.arrangement.clips]
        .sort((a, b) => a.start - b.start || a.lane - b.lane)
        .map((c) => ({ id: c.id, pattern: c.pattern, lane: c.lane, start: c.start, length: c.length })),
      loop: song.arrangement.loop ? { start: song.arrangement.loop.start, end: song.arrangement.loop.end } : null,
    },
  }
}
