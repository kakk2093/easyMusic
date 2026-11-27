/** The part of AudioBuffer the encoder needs (lets tests pass plain arrays). */
export interface PcmSource {
  numberOfChannels: number
  sampleRate: number
  length: number
  getChannelData(channel: number): Float32Array
}

/**
 * Encode audio as a 24-bit PCM WAV file (no dither needed at 24 bits).
 * @param from first sample to write (skips render pre-roll)
 */
export function encodeWav(src: PcmSource, from = 0): ArrayBuffer {
  const channels = src.numberOfChannels
  const frames = Math.max(0, src.length - from)
  const bytesPerSample = 3
  const dataSize = frames * channels * bytesPerSample
  const buf = new ArrayBuffer(44 + dataSize)
  const v = new DataView(buf)
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i))
  }
  text(0, 'RIFF')
  v.setUint32(4, 36 + dataSize, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  v.setUint32(16, 16, true) // fmt chunk size
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, channels, true)
  v.setUint32(24, src.sampleRate, true)
  v.setUint32(28, src.sampleRate * channels * bytesPerSample, true) // byte rate
  v.setUint16(32, channels * bytesPerSample, true) // block align
  v.setUint16(34, 24, true)
  text(36, 'data')
  v.setUint32(40, dataSize, true)

  const data = Array.from({ length: channels }, (_, c) => src.getChannelData(c))
  let offset = 44
  for (let i = from; i < src.length; i++) {
    for (let c = 0; c < channels; c++) {
      const x = Math.max(-1, Math.min(1, data[c][i]))
      const n = Math.round(x < 0 ? x * 0x800000 : x * 0x7fffff)
      v.setUint8(offset, n & 0xff)
      v.setUint8(offset + 1, (n >> 8) & 0xff)
      v.setUint8(offset + 2, (n >> 16) & 0xff)
      offset += 3
    }
  }
  return buf
}

/** Peak level of a rendered buffer, dBFS. */
export function peakDb(src: PcmSource, from = 0): number {
  let peak = 0
  for (let c = 0; c < src.numberOfChannels; c++) {
    const d = src.getChannelData(c)
    for (let i = from; i < src.length; i++) peak = Math.max(peak, Math.abs(d[i]))
  }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity
}
