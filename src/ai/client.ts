/**
 * Client of the optional local AI service (ai-service/, Python). Every call
 * fails softly: the app keeps working when the service is not running.
 */

export interface AiHealth {
  ok: boolean
  version: string
  fake: boolean
  device: string | null
  error: string | null
  features: { search: boolean; separate: boolean; generate: boolean }
  index: { folder: string; files: number } | null
  indexing: string | null
}

export interface AiJob {
  id: string
  kind: string
  status: 'queued' | 'running' | 'done' | 'error'
  progress: number
  message: string
  files: string[]
  result: Record<string, unknown>
}

export interface SearchResult {
  path: string
  score: number
}

export const DEFAULT_AI_URL = 'http://127.0.0.1:8765'

export class AiClient {
  readonly url: string

  constructor(url: string) {
    this.url = url.replace(/\/+$/, '')
  }

  private async request<T>(path: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeoutMs)
    try {
      const res = await fetch(`${this.url}${path}`, { ...init, signal: ctl.signal })
      if (!res.ok) {
        let detail = `HTTP ${res.status}`
        try {
          const body = (await res.json()) as { detail?: unknown }
          if (typeof body.detail === 'string') detail = body.detail
        } catch {
          // not JSON
        }
        throw new Error(detail)
      }
      return (await res.json()) as T
    } finally {
      clearTimeout(timer)
    }
  }

  health(): Promise<AiHealth> {
    return this.request('/health', {}, 2000)
  }

  index(folder: string): Promise<AiJob> {
    return this.request('/index', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder }),
    })
  }

  async search(q: string, k = 50): Promise<{ folder: string; results: SearchResult[] }> {
    return this.request(`/search?${new URLSearchParams({ q, k: String(k) })}`)
  }

  libraryFileUrl(path: string): string {
    return `${this.url}/library/file?${new URLSearchParams({ path })}`
  }

  separate(file: File): Promise<AiJob> {
    const form = new FormData()
    form.append('file', file)
    return this.request('/separate', { method: 'POST', body: form }, 120000)
  }

  generate(prompt: string, seconds: number, seed: number): Promise<AiJob> {
    return this.request('/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, seconds, seed }),
    })
  }

  job(id: string): Promise<AiJob> {
    return this.request(`/jobs/${encodeURIComponent(id)}`)
  }

  async jobFile(id: string, name: string): Promise<ArrayBuffer> {
    const res = await fetch(`${this.url}/jobs/${encodeURIComponent(id)}/files/${encodeURIComponent(name)}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.arrayBuffer()
  }

  /** Poll a job until it is done (local service: polling is cheap). */
  async wait(id: string, onProgress: (job: AiJob) => void, intervalMs = 400): Promise<AiJob> {
    for (;;) {
      const job = await this.job(id)
      onProgress(job)
      if (job.status === 'done') return job
      if (job.status === 'error') throw new Error(job.message || 'The AI job failed')
      await new Promise((r) => setTimeout(r, intervalMs))
    }
  }
}
