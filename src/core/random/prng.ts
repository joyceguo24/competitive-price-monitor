/**
 * Seeded randomness. The same seed always gives the same sequence, on any
 * machine: only 32-bit integer arithmetic and one exact division are used.
 */

const UINT32_RANGE = 4_294_967_296
const FNV_OFFSET_BASIS = 0x811c9dc5
const FNV_PRIME = 0x01000193

/** A small seeded generator (mulberry32). Each call returns the next number from 0 up to, not including, 1. */
export function randomFrom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    const mixed = Math.imul(state ^ (state >>> 15), state | 1)
    const again = mixed ^ (mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61))
    return ((again ^ (again >>> 14)) >>> 0) / UINT32_RANGE
  }
}

/** A 32-bit seed from text (FNV-1a), so every key has a sequence of its own. */
export function seedFromText(text: string): number {
  const codes = Array.from({ length: text.length }, (_, index) => text.charCodeAt(index))
  return codes.reduce((hash, code) => Math.imul(hash ^ code, FNV_PRIME) >>> 0, FNV_OFFSET_BASIS)
}

/** A whole number from `min` to `max`, both included. */
export function integerBetween(random: () => number, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1))
}
