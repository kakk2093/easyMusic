import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiClient, type AiJob } from './client'

const job = (patch: Partial<AiJob>): AiJob => ({
  id: 'j1',
  kind: 'generate',
  status: 'running',
  progress: 0,
  message: '',
  files: [],
  result: {},
  ...patch,
})

function mockFetch(responses: unknown[]) {
  const calls: string[] = []
  const fn = vi.fn(async (url: string) => {
    calls.push(url)
    const body = responses.shift()
    if (body instanceof Error) throw body
    const { status = 200, json } = body as { status?: number; json: unknown }
    return { ok: status < 400, status, json: async () => json } as Response
  })
  vi.stubGlobal('fetch', fn)
  return calls
}

afterEach(() => vi.unstubAllGlobals())

describe('AiClient', () => {
  it('polls a job until it is done and reports progress', async () => {
    mockFetch([
      { json: job({ progress: 0.2 }) },
      { json: job({ progress: 0.7 }) },
      { json: job({ status: 'done', progress: 1, files: ['loop.wav'] }) },
    ])
    const seen: number[] = []
    const done = await new AiClient('http://x/').wait('j1', (j) => seen.push(j.progress), 1)
    expect(done.files).toEqual(['loop.wav'])
    expect(seen).toEqual([0.2, 0.7, 1])
  })

  it('turns a failed job and HTTP errors into readable errors', async () => {
    mockFetch([{ json: job({ status: 'error', message: 'CUDA out of memory' }) }])
    await expect(new AiClient('http://x').wait('j1', () => undefined, 1)).rejects.toThrow('CUDA out of memory')
    mockFetch([{ status: 409, json: { detail: 'No sample folder is indexed yet' } }])
    await expect(new AiClient('http://x').search('kick')).rejects.toThrow('No sample folder is indexed yet')
  })

  it('encodes search queries and file paths', async () => {
    const calls = mockFetch([{ json: { folder: 'D:/S', results: [] } }])
    const c = new AiClient('http://127.0.0.1:8765/')
    await c.search('warm 909 kick & snare')
    expect(calls[0]).toBe('http://127.0.0.1:8765/search?q=warm+909+kick+%26+snare&k=50')
    expect(c.libraryFileUrl('Drums/Kicks/a b.wav')).toBe('http://127.0.0.1:8765/library/file?path=Drums%2FKicks%2Fa+b.wav')
  })
})
