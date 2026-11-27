/**
 * Sample library: audio files from a folder on disk (File System Access API),
 * or files added by hand. Files are read only when previewed or used; using a
 * file copies it into the project (samples/), so songs never depend on the library.
 */

export interface LibraryEntry {
  id: string
  name: string
  /** Folder path inside the library, e.g. "Drums/Kicks". */
  folder: string
  handle?: FileSystemFileHandle
  file?: File
  /** Fetched on use (AI search results that are not in the library folder). */
  url?: string
}

export interface LibraryState {
  entries: LibraryEntry[]
  /** Name of the library folder, or null. */
  folderName: string | null
  /** A folder was used before but needs a click to grant access again. */
  needsReconnect: boolean
  scanning: boolean
  message: string | null
}

const AUDIO = /\.(wav|wave|aif|aiff|mp3|ogg|flac|m4a)$/i
const MAX_FILES = 20000

/** MIME type used when dragging a library entry onto a pad or the slicer. */
export const LIBRARY_DRAG_TYPE = 'application/x-easymusic-sample'

// ---------- tiny IndexedDB helper to remember the folder handle ----------

const DB = 'easymusic'
const STORE = 'kv'

function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(STORE)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    }
  })
}

interface PermissionHandle {
  queryPermission?: (d: { mode: 'read' }) => Promise<PermissionState>
  requestPermission?: (d: { mode: 'read' }) => Promise<PermissionState>
}

export class Library {
  private state: LibraryState = { entries: [], folderName: null, needsReconnect: false, scanning: false, message: null }
  private readonly listeners = new Set<() => void>()
  private dir: FileSystemDirectoryHandle | null = null
  private nextId = 1
  /** Entries that are not listed (e.g. AI search hits served by the AI service). */
  private readonly remote = new Map<string, LibraryEntry>()

  getState = (): LibraryState => this.state

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(patch: Partial<LibraryState>): void {
    this.state = { ...this.state, ...patch }
    for (const fn of this.listeners) fn()
  }

  /** On startup: find the folder used last time (access must be granted again by a click). */
  async restore(): Promise<void> {
    try {
      const handle = await idb<FileSystemDirectoryHandle | undefined>('readonly', (s) => s.get('libraryDir'))
      if (!handle) return
      this.dir = handle
      const perm = await (handle as unknown as PermissionHandle).queryPermission?.({ mode: 'read' })
      if (perm === 'granted') await this.scan()
      else this.set({ folderName: handle.name, needsReconnect: true })
    } catch {
      // No IndexedDB or no stored handle: start empty.
    }
  }

  /** Grant access to the remembered folder again (must run from a click). */
  async reconnect(): Promise<void> {
    if (!this.dir) return
    const perm = await (this.dir as unknown as PermissionHandle).requestPermission?.({ mode: 'read' })
    if (perm === 'granted' || perm === undefined) await this.scan()
  }

  /** Pick a library folder (Chromium). */
  async chooseFolder(): Promise<void> {
    if (!window.showDirectoryPicker) throw new Error('Folder access is not supported in this browser — use "Add files…"')
    this.dir = await window.showDirectoryPicker({ id: 'easymusic-library', mode: 'read' })
    try {
      await idb('readwrite', (s) => s.put(this.dir, 'libraryDir'))
    } catch {
      // Remembering is optional.
    }
    await this.scan()
  }

  /** Use a directory handle directly (also used by tests). */
  async useFolder(dir: FileSystemDirectoryHandle): Promise<void> {
    this.dir = dir
    await this.scan()
  }

  private async scan(): Promise<void> {
    const dir = this.dir
    if (!dir) return
    this.set({ scanning: true, folderName: dir.name, needsReconnect: false, message: null })
    const found: LibraryEntry[] = []
    const walk = async (d: FileSystemDirectoryHandle, path: string): Promise<void> => {
      for await (const [name, handle] of d.entries()) {
        if (found.length >= MAX_FILES || name.startsWith('.')) continue
        if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, path ? `${path}/${name}` : name)
        else if (AUDIO.test(name)) {
          found.push({ id: `lib${this.nextId++}`, name, folder: path, handle: handle as FileSystemFileHandle })
        }
      }
    }
    try {
      await walk(dir, '')
      found.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name))
      const manual = this.state.entries.filter((e) => e.file && !e.handle)
      this.set({
        entries: [...found, ...manual],
        scanning: false,
        message: found.length >= MAX_FILES ? `Showing the first ${MAX_FILES} files` : null,
      })
    } catch (e) {
      this.set({ scanning: false, message: `Cannot read the folder: ${(e as Error).message}` })
    }
  }

  /** Add loose files (any browser). A file with the same name in the same group replaces the earlier one. */
  addFiles(files: Iterable<File>, folder = 'Added'): LibraryEntry[] {
    let entries = this.state.entries
    const added: LibraryEntry[] = []
    for (const f of files) {
      if (!AUDIO.test(f.name)) continue
      entries = entries.filter((e) => !(e.file && !e.handle && e.folder === folder && e.name === f.name))
      const entry = { id: `lib${this.nextId++}`, name: f.name, folder, file: f }
      entries = [...entries, entry]
      added.push(entry)
    }
    this.set({ entries })
    return added
  }

  /** Entry of the library folder at this relative path, if the library shows that folder. */
  findByPath(folder: string, name: string): LibraryEntry | undefined {
    return this.state.entries.find((e) => e.handle && e.folder === folder && e.name === name)
  }

  /** Unlisted entry fetched from a URL on use (same id for the same URL). */
  remoteEntry(path: string, url: string): LibraryEntry {
    let e = this.remote.get(url)
    if (!e) {
      const parts = path.split('/')
      e = { id: `lib${this.nextId++}`, name: parts.pop() ?? path, folder: parts.join('/'), url }
      this.remote.set(url, e)
    }
    return e
  }

  entry(id: string): LibraryEntry | undefined {
    return this.state.entries.find((e) => e.id === id) ?? [...this.remote.values()].find((e) => e.id === id)
  }

  async getFile(id: string): Promise<File> {
    const e = this.entry(id)
    if (!e) throw new Error('Sample not found in the library')
    if (e.file) return e.file
    if (e.url) {
      const res = await fetch(e.url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      e.file = new File([await res.blob()], e.name)
      return e.file
    }
    return e.handle!.getFile()
  }
}
