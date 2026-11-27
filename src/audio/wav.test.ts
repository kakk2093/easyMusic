import { describe, expect, it } from 'vitest'
import { encodeWav, peakDb, type PcmSource } from './wav'

function source(left: number[], right: number[], sampleRate = 44100): PcmSource {
  const data = [Float32Array.from(left), Float32Array.from(right)]
  return { numberOfChannels: 2, sampleRate, length: left.length, getChannelData: (c) => data[c] }
}

const int24 = (v: DataView, offset: number) => {
  const n = v.getUint8(offset) | (v.getUint8(offset + 1) << 8) | (v.getUint8(offset + 2) << 16)
  return n & 0x800000 ? n - 0x1000000 : n
}

describe('WAV encoder', () => {
  it('writes a valid 24-bit stereo header', () => {
    const wav = encodeWav(source([0, 0, 0], [0, 0, 0], 48000))
    const v = new DataView(wav)
    const str = (o: number) => String.fromCharCode(...new Uint8Array(wav, o, 4))
    expect(str(0)).toBe('RIFF')
    expect(str(8)).toBe('WAVE')
    expect(str(12)).toBe('fmt ')
    expect(str(36)).toBe('data')
    expect(v.getUint16(20, true)).toBe(1) // PCM
    expect(v.getUint16(22, true)).toBe(2)
    expect(v.getUint32(24, true)).toBe(48000)
    expect(v.getUint32(28, true)).toBe(48000 * 6)
    expect(v.getUint16(32, true)).toBe(6)
    expect(v.getUint16(34, true)).toBe(24)
    expect(v.getUint32(40, true)).toBe(3 * 6)
    expect(wav.byteLength).toBe(44 + 18)
    expect(v.getUint32(4, true)).toBe(wav.byteLength - 8)
  })

  it('interleaves channels, clips out-of-range samples and skips the pre-roll', () => {
    const wav = encodeWav(source([9, 0.5, -1, 2], [9, -0.5, 1, -2]), 1)
    const v = new DataView(wav)
    expect(v.getUint32(40, true)).toBe(3 * 6)
    expect(int24(v, 44)).toBe(Math.round(0.5 * 0x7fffff))
    expect(int24(v, 47)).toBe(Math.round(-0.5 * 0x800000))
    expect(int24(v, 50)).toBe(-0x800000)
    expect(int24(v, 53)).toBe(0x7fffff)
    expect(int24(v, 56)).toBe(0x7fffff) // 2 clipped to 1
    expect(int24(v, 59)).toBe(-0x800000)
  })

  it('measures the peak', () => {
    expect(peakDb(source([0, 0.5], [0, -0.25]))).toBeCloseTo(-6.02, 1)
    expect(peakDb(source([0, 0], [0, 0]))).toBe(-Infinity)
  })
})
