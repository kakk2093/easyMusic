import type { SchedulerTimer } from './scheduler'

/**
 * Timer that ticks from a Web Worker. Browsers throttle main-thread timers in
 * background tabs (to ~1 s), workers are throttled much less, so the
 * scheduler keeps up even when the window is not focused. Falls back to
 * setInterval if workers are unavailable.
 */
const WORKER_SOURCE = `
let id = null;
onmessage = (e) => {
  const msg = e.data;
  if (msg.cmd === 'start') {
    if (id !== null) clearInterval(id);
    id = setInterval(() => postMessage(0), msg.interval);
  } else if (msg.cmd === 'stop') {
    if (id !== null) clearInterval(id);
    id = null;
  }
};
`

export class WorkerTimer implements SchedulerTimer {
  private worker: Worker | null = null
  private fallbackId: ReturnType<typeof setInterval> | null = null
  private tickFn: (() => void) | null = null

  constructor() {
    try {
      const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }))
      this.worker = new Worker(url)
      URL.revokeObjectURL(url)
      this.worker.onmessage = () => this.tickFn?.()
    } catch {
      this.worker = null
    }
  }

  start(tick: () => void, intervalMs: number): void {
    this.tickFn = tick
    if (this.worker) {
      this.worker.postMessage({ cmd: 'start', interval: intervalMs })
    } else {
      if (this.fallbackId !== null) clearInterval(this.fallbackId)
      this.fallbackId = setInterval(tick, intervalMs)
    }
  }

  stop(): void {
    this.tickFn = null
    this.worker?.postMessage({ cmd: 'stop' })
    if (this.fallbackId !== null) clearInterval(this.fallbackId)
    this.fallbackId = null
  }
}
