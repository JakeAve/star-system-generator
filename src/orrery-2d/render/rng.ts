// Renderer-local seeding. Completely independent of src/core/rng.ts's RNG —
// never call into or advance the generator's RNG stream from here. Every
// body's visual seed is derived from its own already-assigned `id`, so the
// same body always looks the same and generation stays unaffected.

/** Deterministic PRNG (Mulberry32) — same seed always yields the same
 * sequence of numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return function (): number {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a string hash — turns a body's stable `id` (plus an optional salt,
 * so one body can drive several independent-looking random streams) into a
 * numeric seed for `mulberry32`. */
export function seedFromId(id: string, salt = 0): number {
  let hash = (0x811c9dc5 ^ salt) >>> 0;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
