/** Fader taper: dB <-> position (0..1). */

const MIN = -60
const MAX = 6
/** Position (0..1) of the -24 dB mark: the top three quarters cover -24..+6 dB, where mixing happens. */
const KNEE_POS = 0.25
const KNEE_DB = -24

export function dbToPos(db: number): number {
  if (db <= KNEE_DB) return ((Math.max(db, MIN) - MIN) / (KNEE_DB - MIN)) * KNEE_POS
  return KNEE_POS + ((Math.min(db, MAX) - KNEE_DB) / (MAX - KNEE_DB)) * (1 - KNEE_POS)
}

export function posToDb(pos: number): number {
  const p = Math.min(1, Math.max(0, pos))
  if (p <= KNEE_POS) return MIN + (p / KNEE_POS) * (KNEE_DB - MIN)
  return KNEE_DB + ((p - KNEE_POS) / (1 - KNEE_POS)) * (MAX - KNEE_DB)
}
