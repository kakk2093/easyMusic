/**
 * Project folder I/O. A song is a folder:
 *
 *   my-song/
 *     song.json
 *     samples/*.wav
 *
 * In Chromium browsers the File System Access API lets us read and write the
 * folder directly. Elsewhere we fall back to downloading song.json and to
 * opening song.json together with its sample files from a file picker.
 * (Tauri can later replace this module with real file system access.)
 */
import { parseSong, songToJson } from './serialize'
import type { Song } from './types'

export const SONG_FILE = 'song.json'

// Minimal typings: showDirectoryPicker is not in lib.dom yet.
interface DirectoryPickerOptions {
  id?: string
  mode?: 'read' | 'readwrite'
}
declare global {
  interface Window {
    showDirectoryPicker?: (options?: DirectoryPickerOptions) => Promise<FileSystemDirectoryHandle>
  }
}

export const supportsProjectFolders = (): boolean => typeof window.showDirectoryPicker === 'function'

export interface OpenedProject {
  song: Song
  /** Display name (folder or file name). */
  name: string
  readFile: (path: string) => Promise<ArrayBuffer | null>
  /** Folder handle, when opened through the File System Access API. */
  dir?: FileSystemDirectoryHandle
}

export interface ProjectFile {
  path: string
  bytes: ArrayBuffer
}

async function getFileHandle(
  dir: FileSystemDirectoryHandle,
  path: string,
  create: boolean,
): Promise<FileSystemFileHandle> {
  const parts = path.split('/').filter(Boolean)
  let current = dir
  for (const part of parts.slice(0, -1)) current = await current.getDirectoryHandle(part, { create })
  return current.getFileHandle(parts[parts.length - 1], { create })
}

async function writeFile(dir: FileSystemDirectoryHandle, path: string, data: string | ArrayBuffer): Promise<void> {
  const handle = await getFileHandle(dir, path, true)
  const writable = await handle.createWritable()
  await writable.write(data)
  await writable.close()
}

export async function pickFolder(): Promise<FileSystemDirectoryHandle> {
  if (!window.showDirectoryPicker) throw new Error('Folder access is not supported in this browser')
  return window.showDirectoryPicker({ id: 'easymusic-project', mode: 'readwrite' })
}

/** Write song.json and all user samples into the project folder. */
export async function saveToFolder(dir: FileSystemDirectoryHandle, song: Song, files: ProjectFile[]): Promise<void> {
  for (const f of files) await writeFile(dir, f.path, f.bytes)
  await writeFile(dir, SONG_FILE, songToJson(song))
}

export async function openFolder(dir: FileSystemDirectoryHandle): Promise<OpenedProject> {
  let text: string
  try {
    text = await (await (await dir.getFileHandle(SONG_FILE)).getFile()).text()
  } catch {
    throw new Error(`The folder "${dir.name}" has no ${SONG_FILE}`)
  }
  return {
    song: parseSong(text),
    name: dir.name,
    dir,
    readFile: async (path) => {
      try {
        return await (await (await getFileHandle(dir, path, false)).getFile()).arrayBuffer()
      } catch {
        return null
      }
    },
  }
}

/**
 * Fallback: song.json plus any sample files picked together. Samples are
 * matched by file name, since a plain file picker gives no folder structure.
 */
export async function openFromFiles(fileList: FileList | File[]): Promise<OpenedProject> {
  const files = [...fileList]
  const json = files.find((f) => f.name.toLowerCase().endsWith('.json'))
  if (!json) throw new Error('Pick song.json (and its sample files)')
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f]))
  return {
    song: parseSong(await json.text()),
    name: json.name,
    readFile: async (path) => {
      const name = path.split('/').pop()?.toLowerCase() ?? ''
      const f = byName.get(name)
      return f ? f.arrayBuffer() : null
    },
  }
}

/** Fallback: download song.json (samples must be copied into samples/ by hand). */
export function downloadSongJson(song: Song, fileName = SONG_FILE): void {
  const blob = new Blob([songToJson(song)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
