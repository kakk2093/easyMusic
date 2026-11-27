import { AiClient, DEFAULT_AI_URL, type AiHealth, type AiJob, type SearchResult } from '../ai/client'
import type { Library } from './library'
import type { Store } from './store'

/** One long-running AI task shown in the UI. */
export interface AiTask {
  kind: 'index' | 'separate' | 'generate'
  progress: number
  message: string
  error?: string
}

/** A finished result: audio files that went into the library. */
export interface AiResult {
  kind: 'separate' | 'generate'
  title: string
  /** Library entry ids of the files. */
  entries: { id: string; name: string }[]
}

export interface AiState {
  url: string
  status: 'checking' | 'ready' | 'off'
  health: AiHealth | null
  error: string | null
  /** Full path of the sample folder on disk that the service indexes. */
  indexFolder: string
  tasks: Partial<Record<AiTask['kind'], AiTask>>
  results: AiResult[]
}

const LS_URL = 'easymusic.ai.url'
const LS_FOLDER = 'easymusic.ai.folder'

function readLs(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

function writeLs(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private window: settings just are not remembered.
  }
}

/**
 * Connection to the optional AI service and its results. The app never needs
 * it; when it is off, the AI features simply say how to start it.
 */
export class Ai {
  private state: AiState = {
    url: readLs(LS_URL, DEFAULT_AI_URL),
    status: 'checking',
    health: null,
    error: null,
    indexFolder: readLs(LS_FOLDER, ''),
    tasks: {},
    results: [],
  }
  private readonly listeners = new Set<() => void>()
  private readonly library: Library
  private readonly store: Store
  private client: AiClient

  constructor(library: Library, store: Store) {
    this.library = library
    this.store = store
    this.client = new AiClient(this.state.url)
  }

  getState = (): AiState => this.state

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(patch: Partial<AiState>): void {
    this.state = { ...this.state, ...patch }
    for (const fn of this.listeners) fn()
  }

  private setTask(kind: AiTask['kind'], task: AiTask | null): void {
    const tasks = { ...this.state.tasks }
    if (task) tasks[kind] = task
    else delete tasks[kind]
    this.set({ tasks })
  }

  get ready(): boolean {
    return this.state.status === 'ready' && !!this.state.health?.ok
  }

  setUrl(url: string): void {
    writeLs(LS_URL, url)
    this.client = new AiClient(url)
    this.set({ url })
    void this.check()
  }

  /** Ask the service how it is; re-index the remembered folder if the service lost it. */
  async check(): Promise<void> {
    this.set({ status: 'checking' })
    try {
      const health = await this.client.health()
      this.set({ status: 'ready', health, error: null })
      if (health.ok && !health.index && !health.indexing && this.state.indexFolder && !this.state.tasks.index) {
        void this.indexFolder(this.state.indexFolder).catch(() => undefined)
      }
    } catch {
      this.set({ status: 'off', health: null, error: null })
    }
  }

  private track(kind: AiTask['kind']) {
    return (job: AiJob) => this.setTask(kind, { kind, progress: job.progress, message: job.message })
  }

  /** Build the search index for a folder (only new / changed files are processed). */
  async indexFolder(folder: string): Promise<void> {
    writeLs(LS_FOLDER, folder)
    this.set({ indexFolder: folder })
    this.setTask('index', { kind: 'index', progress: 0, message: 'Starting…' })
    try {
      const job = await this.client.index(folder)
      await this.client.wait(job.id, this.track('index'))
      this.setTask('index', null)
      await this.check()
    } catch (e) {
      this.setTask('index', { kind: 'index', progress: 0, message: '', error: (e as Error).message })
      throw e
    }
  }

  /**
   * Search samples by description. Results become library entries: the
   * library's own file when the folders match, otherwise fetched from the service.
   */
  async search(q: string): Promise<{ id: string; name: string; folder: string; score: number }[]> {
    const { results } = await this.client.search(q)
    return results.map((r: SearchResult) => {
      const parts = r.path.split('/')
      const name = parts.pop() ?? r.path
      const folder = parts.join('/')
      const local = this.library.findByPath(folder, name)
      const entry = local ?? this.library.remoteEntry(r.path, this.client.libraryFileUrl(r.path))
      return { id: entry.id, name, folder, score: r.score }
    })
  }

  private async collect(job: AiJob, folder: string): Promise<{ id: string; name: string }[]> {
    const files = await Promise.all(
      job.files.map(async (name) => new File([await this.client.jobFile(job.id, name)], name, { type: 'audio/wav' })),
    )
    return this.library.addFiles(files, folder).map((e) => ({ id: e.id, name: e.name }))
  }

  /** Split a song into drums / bass / other / vocals. The stems go into the library. */
  async separate(file: File): Promise<AiResult> {
    this.setTask('separate', { kind: 'separate', progress: 0, message: 'Uploading…' })
    try {
      const job = await this.client.wait((await this.client.separate(file)).id, this.track('separate'))
      const result: AiResult = {
        kind: 'separate',
        title: `Stems of ${file.name}`,
        entries: await this.collect(job, 'AI stems'),
      }
      this.set({ results: [result, ...this.state.results].slice(0, 12) })
      this.setTask('separate', null)
      return result
    } catch (e) {
      this.setTask('separate', { kind: 'separate', progress: 0, message: '', error: (e as Error).message })
      throw e
    }
  }

  /**
   * Generate a loop of `bars` bars at the song tempo. With `withKey` the song's
   * tempo and key are added to the description. The loop goes into the library;
   * the author decides whether to use it.
   */
  async generate(prompt: string, bars: number, seed: number, withKey: boolean): Promise<AiResult> {
    const song = this.store.getState().song
    const seconds = (bars * 4 * 60) / song.bpm
    const scale = song.key.scale.replace(/([A-Z])/g, ' $1').toLowerCase()
    const full = withKey ? `${prompt}, ${Math.round(song.bpm)} bpm, ${song.key.root} ${scale}` : prompt
    this.setTask('generate', { kind: 'generate', progress: 0, message: 'Starting…' })
    try {
      const job = await this.client.wait((await this.client.generate(full, seconds, seed)).id, this.track('generate'))
      const result: AiResult = { kind: 'generate', title: `“${prompt}” · ${bars} bar${bars > 1 ? 's' : ''} · seed ${seed}`, entries: await this.collect(job, 'AI loops') }
      this.set({ results: [result, ...this.state.results].slice(0, 12) })
      this.setTask('generate', null)
      return result
    } catch (e) {
      this.setTask('generate', { kind: 'generate', progress: 0, message: '', error: (e as Error).message })
      throw e
    }
  }
}
