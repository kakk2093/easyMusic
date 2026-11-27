import { LIMITS, SONG_FORMAT, SONG_VERSION, type Pad, type Pattern, type SampleRef, type Song } from './types'

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const round = (v: number, digits: number) => {
  const k = 10 ** digits
  return Math.round(v * k) / k
}

/** Serialize a song to pretty, diff-friendly JSON (the steps of one pad on one line). */
export function songToJson(song: Song): string {
  const json = JSON.stringify(normalizeSong(song), null, 2)
  return (
    json
      // Plain number arrays (step rows) on a single line.
      .replace(/\[\s*(-?[\d.]+(?:,\s*-?[\d.]+)*)\s*\]/g, (_m, inner: string) => `[${inner.split(/,\s*/).join(', ')}]`)
      // Single-key sample objects on a single line: { "builtin": "kick" }.
      .replace(/\{\s*("(?:builtin|file|url)": "(?:[^"\\]|\\.)*")\s*\}/g, '{ $1 }') + '\n'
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

function parsePad(v: unknown, index: number): Pad {
  const where = `pads[${index}]`
  if (!v || typeof v !== 'object') fail(`${where} must be an object`)
  const o = v as Record<string, unknown>
  if (typeof o.id !== 'string' || !o.id) fail(`${where}: "id" must be a non-empty string`)
  return {
    id: o.id,
    name: typeof o.name === 'string' ? o.name : o.id,
    sample: parseSample(o.sample, where),
    volume: num(o.volume, 0, LIMITS.volume.min, LIMITS.volume.max),
    pitch: num(o.pitch, 0, LIMITS.pitch.min, LIMITS.pitch.max),
    decay: num(o.decay, LIMITS.decay.max, LIMITS.decay.min, LIMITS.decay.max),
    pan: num(o.pan, 0, LIMITS.pan.min, LIMITS.pan.max),
    mute: o.mute === true,
    solo: o.solo === true,
  }
}

function parsePattern(v: unknown, index: number, padIds: string[]): Pattern {
  const where = `patterns[${index}]`
  if (!v || typeof v !== 'object') fail(`${where} must be an object`)
  const o = v as Record<string, unknown>
  const length =
    typeof o.length === 'number' && Number.isInteger(o.length) && o.length > 0 && o.length <= 64 ? o.length : 16
  const rawSteps = o.steps && typeof o.steps === 'object' ? (o.steps as Record<string, unknown>) : {}
  const steps: Record<string, number[]> = {}
  for (const id of padIds) {
    const row = Array.isArray(rawSteps[id]) ? (rawSteps[id] as unknown[]) : []
    steps[id] = Array.from({ length }, (_, i) => num(row[i], 0, 0, 1))
  }
  return {
    id: typeof o.id === 'string' ? o.id : `pattern${index + 1}`,
    name: typeof o.name === 'string' ? o.name : `Pattern ${index + 1}`,
    length,
    steps,
  }
}

/** Parse and validate song.json text. Throws SongParseError with a readable message. */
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
  const ids = new Set<string>()
  for (const p of pads) {
    if (ids.has(p.id)) fail(`Duplicate pad id "${p.id}"`)
    ids.add(p.id)
  }
  const padIds = pads.map((p) => p.id)
  const rawPatterns: unknown[] = Array.isArray(o.patterns) && o.patterns.length > 0 ? o.patterns : [{}]
  return {
    format: SONG_FORMAT,
    version: SONG_VERSION,
    bpm: num(o.bpm, 120, LIMITS.bpm.min, LIMITS.bpm.max),
    pads,
    patterns: rawPatterns.map((p, i) => parsePattern(p, i, padIds)),
  }
}

/** Copy with rounded numbers and a fixed key order, so files diff nicely. */
export function normalizeSong(song: Song): Song {
  return {
    format: SONG_FORMAT,
    version: SONG_VERSION,
    bpm: round(song.bpm, 2),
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
    })),
    patterns: song.patterns.map((pt) => ({
      id: pt.id,
      name: pt.name,
      length: pt.length,
      steps: Object.fromEntries(
        song.pads.map((p) => [p.id, Array.from({ length: pt.length }, (_, i) => round(pt.steps[p.id]?.[i] ?? 0, 2))]),
      ),
    })),
  }
}
