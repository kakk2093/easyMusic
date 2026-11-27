import { engine, library } from '../state/app'

/** Decoded previews, most recent last (small cache so clicking around is instant). */
const previewCache = new Map<string, AudioBuffer>()

/** Decode (cached) and play a library entry. */
export async function previewEntry(id: string): Promise<void> {
  let buf = previewCache.get(id)
  if (!buf) {
    buf = await engine.decode(await (await library.getFile(id)).arrayBuffer())
    previewCache.set(id, buf)
    if (previewCache.size > 24) previewCache.delete(previewCache.keys().next().value!)
  }
  engine.previewBuffer(buf)
}
