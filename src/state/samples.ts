import type { AudioEngine } from '../audio/engine'
import { isBuiltinDrum } from '../audio/drumSynth'
import type { SampleRef, Song } from '../song/types'
import type { Store } from './store'

/** Original bytes of a user sample, kept so the project can be saved with its samples. */
export interface SampleFile {
  /** Path inside the project folder, e.g. "samples/kick.wav". */
  path: string
  bytes: ArrayBuffer
}

/** Reads a file path (relative to the project folder) or returns null when it is not available. */
export type FileResolver = (path: string) => Promise<ArrayBuffer | null>

export const SAMPLE_DIR = 'samples'

function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '')
}

/** Strip characters that are invalid in file names on Windows / macOS / Linux. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*]/g, '_').trim()
  return cleaned || 'sample.wav'
}

/**
 * Decodes and assigns samples to pads, and remembers the original bytes of
 * user files so they can be written to the project's samples/ folder.
 */
export class SampleLibrary {
  private readonly engine: AudioEngine
  private readonly store: Store
  private readonly files = new Map<string, SampleFile>()

  constructor(engine: AudioEngine, store: Store) {
    this.engine = engine
    this.store = store
  }

  /** User sample bytes by pad id. */
  fileFor(padId: string): SampleFile | undefined {
    return this.files.get(padId)
  }

  /** Choose a samples/ path for a new file that does not clash with a different file. */
  private uniquePath(padId: string, fileName: string, bytes: ArrayBuffer): string {
    const safe = safeFileName(fileName)
    const ext = safe.match(/\.[^.]+$/)?.[0] ?? ''
    const stem = baseName(safe)
    for (let i = 1; ; i++) {
      const path = `${SAMPLE_DIR}/${i === 1 ? stem : `${stem}-${i}`}${ext}`
      const clash = [...this.files.entries()].find(([id, f]) => id !== padId && f.path === path)
      if (!clash || clash[1].bytes.byteLength === bytes.byteLength) return path
    }
  }

  /** Load a file dropped or picked by the user onto a pad. */
  async assignFile(padId: string, file: File): Promise<void> {
    this.store.setSampleStatus(padId, { state: 'loading' })
    try {
      const bytes = await file.arrayBuffer()
      const buffer = await this.engine.decode(bytes)
      const path = this.uniquePath(padId, file.name, bytes)
      this.files.set(padId, { path, bytes })
      this.engine.setBuffer(padId, buffer)
      this.store.updatePad(padId, { sample: { file: path }, name: baseName(file.name) })
      this.store.setSampleStatus(padId, { state: 'ok' })
    } catch (e) {
      this.store.setSampleStatus(padId, { state: 'error', message: `Cannot decode "${file.name}": ${(e as Error).message}` })
      throw e
    }
  }

  /** Assign a built-in drum to a pad. */
  assignBuiltin(padId: string, name: string): void {
    if (!isBuiltinDrum(name)) return
    this.files.delete(padId)
    this.engine.setBuffer(padId, this.engine.builtinBuffer(name))
    this.store.updatePad(padId, { sample: { builtin: name } })
    this.store.setSampleStatus(padId, { state: 'ok' })
  }

  forget(padId: string): void {
    this.files.delete(padId)
    this.engine.setBuffer(padId, null)
  }

  /** Load the samples of every pad of a freshly opened song. */
  async loadAll(song: Song, resolve: FileResolver): Promise<void> {
    this.files.clear()
    await Promise.all(song.pads.map((pad) => this.loadRef(pad.id, pad.sample, resolve)))
  }

  private async loadRef(padId: string, ref: SampleRef, resolve: FileResolver): Promise<void> {
    this.engine.setBuffer(padId, null)
    if (!ref) {
      this.store.setSampleStatus(padId, { state: 'empty' })
      return
    }
    if ('builtin' in ref) {
      if (isBuiltinDrum(ref.builtin)) {
        this.engine.setBuffer(padId, this.engine.builtinBuffer(ref.builtin))
        this.store.setSampleStatus(padId, { state: 'ok' })
      } else {
        this.store.setSampleStatus(padId, { state: 'error', message: `Unknown built-in sound "${ref.builtin}"` })
      }
      return
    }
    this.store.setSampleStatus(padId, { state: 'loading' })
    try {
      let bytes: ArrayBuffer | null
      if ('file' in ref) {
        bytes = await resolve(ref.file)
        if (!bytes) {
          this.store.setSampleStatus(padId, { state: 'missing', message: `File not found: ${ref.file}` })
          return
        }
        this.files.set(padId, { path: ref.file, bytes })
      } else {
        const res = await fetch(ref.url)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        bytes = await res.arrayBuffer()
      }
      this.engine.setBuffer(padId, await this.engine.decode(bytes))
      this.store.setSampleStatus(padId, { state: 'ok' })
    } catch (e) {
      const what = 'file' in ref ? ref.file : ref.url
      this.store.setSampleStatus(padId, { state: 'error', message: `Cannot load ${what}: ${(e as Error).message}` })
    }
  }
}
