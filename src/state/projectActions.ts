import {
  downloadSongJson,
  openFolder,
  openFromFiles,
  pickFolder,
  saveToFolder,
  supportsProjectFolders,
  type OpenedProject,
  type ProjectFile,
} from '../song/project'
import { createDefaultSong } from '../song/defaults'
import { samples, store } from './app'

/** Folder of the currently open project (File System Access API only). */
let currentDir: FileSystemDirectoryHandle | null = null

export function currentProjectName(): string | null {
  return currentDir?.name ?? null
}

function collectFiles(): ProjectFile[] {
  const out = new Map<string, ProjectFile>()
  for (const pad of store.getState().song.pads) {
    const f = samples.fileFor(pad.id)
    if (f && pad.sample && 'file' in pad.sample) out.set(f.path, { path: f.path, bytes: f.bytes })
  }
  return [...out.values()]
}

async function load(project: OpenedProject): Promise<string[]> {
  store.replaceSong(project.song)
  await samples.loadAll(project.song, project.readFile)
  const problems = Object.values(store.getState().samples)
    .filter((s) => s.state === 'missing' || s.state === 'error')
    .map((s) => s.message ?? 'sample problem')
  return problems
}

export function newSong(): void {
  currentDir = null
  const song = createDefaultSong()
  store.replaceSong(song)
  void samples.loadAll(song, async () => null)
}

/**
 * Save the project. Returns a message for the status line.
 * With folder access: writes song.json + samples/ into the project folder.
 * Without: downloads song.json.
 */
export async function saveSong(saveAs = false): Promise<string> {
  const song = store.getState().song
  if (supportsProjectFolders()) {
    const dir = !saveAs && currentDir ? currentDir : await pickFolder()
    await saveToFolder(dir, song, collectFiles())
    currentDir = dir
    return `Saved to folder "${dir.name}"`
  }
  downloadSongJson(song)
  const files = collectFiles()
  return files.length
    ? `Downloaded song.json. Put these next to it: ${files.map((f) => f.path).join(', ')}`
    : 'Downloaded song.json'
}

/** Open a project folder (File System Access API). */
export async function openSongFolder(): Promise<string> {
  const dir = await pickFolder()
  const problems = await load(await openFolder(dir))
  currentDir = dir
  return problems.length ? `Opened "${dir.name}" with problems: ${problems.join('; ')}` : `Opened "${dir.name}"`
}

/** Open song.json plus its sample files picked together. */
export async function openSongFiles(files: FileList | File[]): Promise<string> {
  const project = await openFromFiles(files)
  const problems = await load(project)
  currentDir = null
  return problems.length ? `Opened ${project.name}. ${problems.join('; ')}` : `Opened ${project.name}`
}
