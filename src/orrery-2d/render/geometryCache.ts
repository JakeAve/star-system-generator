export interface GeometryCache<T> {
  getOrBuild(id: string, build: () => T): T;
  clear(): void;
}

/**
 * The one sanctioned per-body geometry cache. MUST be keyed by the body's
 * real `id` — never by category (`"surface|climate"`, `"type|climate"`,
 * etc.). A category-keyed cache was the exact bug that made every body in a
 * category render with identical crater positions/asteroid shape/band phase
 * during prototyping — see docs/superpowers/specs/
 * 2026-07-09-2d-renderer-planet-diversity-design.md, "Per-body variation
 * architecture." Every render module in this directory uses this factory
 * instead of hand-rolling its own cache object.
 */
export function createGeometryCache<T>(): GeometryCache<T> {
  const map = new Map<string, T>();
  return {
    getOrBuild(id: string, build: () => T): T {
      const existing = map.get(id);
      if (existing !== undefined) return existing;
      const built = build();
      map.set(id, built);
      return built;
    },
    clear(): void {
      map.clear();
    },
  };
}
