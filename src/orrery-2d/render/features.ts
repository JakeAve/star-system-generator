/** One seeded "placement variation" feature — the shared primitive reused
 * for craters, lava patches, dust devils, continents, storms, etc. across
 * every body type. `angle`/`dist` are polar coordinates relative to the
 * body's own center, both as fractions of the body's visual radius; the
 * caller multiplies by the actual on-screen radius at draw time.
 * `alwaysFirst` pins index 0's threshold to 0 so at least one instance of
 * the feature is already visible at zoom t=0. */
export interface SeededBlob {
  angle: number;
  dist: number;
  size: number;
  threshold: number;
}

export function buildSeededBlobs(
  rand: () => number,
  count: number,
  distMin: number,
  distMax: number,
  sizeMin: number,
  sizeMax: number,
  thresholdStart: number,
  thresholdStep: number,
  alwaysFirst: boolean,
): SeededBlob[] {
  const out: SeededBlob[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      angle: rand() * Math.PI * 2,
      dist: distMin + rand() * (distMax - distMin),
      size: sizeMin + rand() * (sizeMax - sizeMin),
      threshold: alwaysFirst && i === 0
        ? 0
        : thresholdStart + i * thresholdStep + rand() * (thresholdStep * 0.5),
    });
  }
  return out;
}

/** A seeded crack/canyon/fissure line segment, endpoints in the same
 * fraction-of-radius polar terms as SeededBlob (a0/d0 = start angle/dist,
 * a1/d1 = end angle/dist). */
export interface SeededCrack {
  a0: number;
  a1: number;
  d0: number;
  d1: number;
  threshold: number;
}

export function buildSeededCracks(
  rand: () => number,
  count: number,
  distMin: number,
  distMax: number,
  angleSpread: number,
  thresholdStart: number,
  thresholdStep: number,
): SeededCrack[] {
  const out: SeededCrack[] = [];
  for (let i = 0; i < count; i++) {
    const a0 = rand() * Math.PI * 2;
    out.push({
      a0,
      a1: a0 + (rand() - 0.5) * angleSpread,
      d0: distMin + rand() * (distMax - distMin) * 0.3,
      d1: distMin + rand() * (distMax - distMin),
      threshold: thresholdStart + i * thresholdStep +
        rand() * (thresholdStep * 0.5),
    });
  }
  return out;
}

/** One vertex of a seeded irregular polygon silhouette — `r` is a unit-circle
 * multiplier (1 = the nominal radius); the caller scales by the body's
 * actual on-screen radius. Used for asteroid/comet-nucleus shapes, which
 * aren't spheres below the hydrostatic-equilibrium size. */
export interface PolygonVertex {
  angle: number;
  r: number;
}

export function buildIrregularPolygon(
  rand: () => number,
  vertexCount: number,
  wobble: number,
): PolygonVertex[] {
  const h1 = rand() * Math.PI * 2;
  const h2 = rand() * Math.PI * 2;
  const a1 = 0.15 + rand() * 0.15;
  const a2 = 0.08 + rand() * 0.1;
  const pts: PolygonVertex[] = [];
  for (let i = 0; i < vertexCount; i++) {
    const angle = (i / vertexCount) * Math.PI * 2;
    const w = 1 +
      Math.sin(angle * 2 + h1) * a1 * wobble +
      Math.sin(angle * 3 + h2) * a2 * wobble;
    pts.push({ angle, r: w });
  }
  return pts;
}
