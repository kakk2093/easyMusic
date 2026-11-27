/** Seeded random numbers: the same seed always gives the same draft. */
export type Rand = () => number

export function rng(seed: number): Rand {
  let a = (seed * 2654435761) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const chance = (r: Rand, p: number) => r() < p
export const pick = <T>(r: Rand, items: readonly T[]): T => items[Math.floor(r() * items.length)]
/** Random number in [a, b). */
export const between = (r: Rand, a: number, b: number) => a + r() * (b - a)
