/**
 * Transient (onset) detection and slice helpers for the slicer. Pure functions
 * on sample arrays, no Web Audio, so they are unit-testable.
 */

/** Mix all channels down to one array. */
export function mixDown(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const out = new Float32Array(channels[0].length)
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i] += ch[i] / channels.length
  return out
}

/**
 * Onset strength per frame: rise of the log energy of a high-passed signal.
 * Drum hits show up as sharp positive jumps; sustained sound does not.
 */
function onsetStrength(data: Float32Array, hop: number): Float32Array {
  const frames = Math.max(1, Math.floor(data.length / hop))
  const energy = new Float32Array(frames)
  let prev = 0
  for (let f = 0; f < frames; f++) {
    let sum = 0
    const end = Math.min(data.length, (f + 1) * hop)
    for (let i = f * hop; i < end; i++) {
      // First difference = simple high-pass, emphasizes attacks.
      const d = data[i] - prev
      prev = data[i]
      sum += d * d
    }
    energy[f] = Math.log10(1e-9 + sum / hop)
  }
  const strength = new Float32Array(frames)
  for (let f = 1; f < frames; f++) strength[f] = Math.max(0, energy[f] - energy[f - 1])
  return strength
}

export interface OnsetOptions {
  /** 0 = only the strongest hits, 1 = every small transient. */
  sensitivity?: number
  /** Minimum distance between slices, seconds. */
  minGap?: number
  /** Upper limit of slices (the strongest are kept). */
  maxSlices?: number
}

/**
 * Detect transients and return slice start times in seconds, sorted, always
 * starting with 0.
 */
export function detectOnsets(data: Float32Array, sampleRate: number, options: OnsetOptions = {}): number[] {
  const sensitivity = Math.min(1, Math.max(0, options.sensitivity ?? 0.5))
  const minGap = options.minGap ?? 0.06
  const maxSlices = options.maxSlices ?? 16
  const hop = 256
  const strength = onsetStrength(data, hop)
  const frameSec = hop / sampleRate

  // Threshold relative to the strongest rise in the file.
  let max = 0
  for (const v of strength) max = Math.max(max, v)
  if (max <= 0) return [0]
  const threshold = max * (0.6 - 0.55 * sensitivity)

  // Local maxima above the threshold.
  const peaks: { time: number; value: number }[] = []
  for (let f = 1; f < strength.length - 1; f++) {
    const v = strength[f]
    if (v >= threshold && v >= strength[f - 1] && v > strength[f + 1]) {
      // The attack lies inside frame f; take its start (slightly early is better than late).
      peaks.push({ time: f * frameSec, value: v })
    }
  }

  // Keep the strongest peaks that respect the minimum gap.
  peaks.sort((a, b) => b.value - a.value)
  const chosen: number[] = []
  for (const p of peaks) {
    if (chosen.length >= maxSlices) break
    if (chosen.every((t) => Math.abs(t - p.time) >= minGap)) chosen.push(p.time)
  }
  // A slice always starts at 0; drop a detected onset right at the start.
  const times = chosen.filter((t) => t >= minGap).sort((a, b) => a - b)
  const out = [0, ...times].slice(0, maxSlices)
  return out.map((t) => snapToQuiet(data, sampleRate, t))
}

/**
 * Move a slice point back to the quietest sample in the 5 ms before it, so
 * a slice starts just before its attack instead of in the middle of it.
 */
export function snapToQuiet(data: Float32Array, sampleRate: number, time: number): number {
  if (time <= 0) return 0
  const at = Math.round(time * sampleRate)
  const from = Math.max(0, at - Math.round(0.005 * sampleRate))
  let best = at
  for (let i = at; i >= from; i--) if (Math.abs(data[i] ?? 0) < Math.abs(data[best] ?? 0)) best = i
  return best / sampleRate
}

/** `n` equal slices over `duration` seconds. */
export function equalSlices(duration: number, n: number): number[] {
  const count = Math.max(1, Math.round(n))
  return Array.from({ length: count }, (_, i) => (i * duration) / count)
}

/** Turn sorted slice start times into [start, end) regions covering the whole sample. */
export function regionsFrom(starts: number[], duration: number): { start: number; end: number }[] {
  const sorted = [...new Set(starts.map((t) => Math.min(Math.max(0, t), duration)))].sort((a, b) => a - b)
  if (sorted[0] !== 0) sorted.unshift(0)
  return sorted.map((start, i) => ({ start, end: i + 1 < sorted.length ? sorted[i + 1] : duration })).filter((r) => r.end - r.start > 0.001)
}

/**
 * Guess how many bars a loop is at the song tempo: the power of two (1, 2, 4, 8)
 * closest to duration / bar length. Returns the bars and the tempo that would
 * make the loop exactly that long.
 */
export function estimateBars(duration: number, bpm: number): { bars: number; loopBpm: number } {
  const barSec = (4 * 60) / bpm
  const raw = duration / barSec
  let bars = 1
  for (const b of [1, 2, 4, 8]) if (Math.abs(Math.log2(raw / b)) < Math.abs(Math.log2(raw / bars))) bars = b
  return { bars, loopBpm: (bars * 4 * 60) / duration }
}
