export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** Fade-in alpha for one feature: 0 before `threshold`, ramping to 1 over
 * `width` of zoom progress past it. `t` and `threshold` are both in [0,1]. */
export function revealAlpha(
  t: number,
  threshold: number,
  width: number,
): number {
  return clamp01((t - threshold) / width);
}

/**
 * Per-body zoom-in progress ∈ [0,1], relative to how big THIS body can ever
 * get on screen — not an absolute pixel target. engine.ts hard-caps camera
 * scale at `camScaleCap` (500, both the scroll/pinch zoom handlers and
 * `focus()`'s target-scale clamp), so a body's on-screen radius can never
 * exceed `camScaleCap * visualR` no matter how far the user zooms. An
 * earlier version of this function compared against a fixed absolute
 * `maxPx` (e.g. 70) — reachable for large gas giants, but never reachable
 * for small/typical bodies (most rocky planets, asteroids, moons sit near
 * kinematics.ts's MIN_VISUAL_RADIUS floor, whose max possible on-screen
 * size at the camera cap is under 10px), silently capping zoom-reveal
 * progress near 0 forever for the majority of bodies. Comparing against
 * `camScaleCap * visualR` instead guarantees t=1 is reached at the
 * camera's actual maximum zoom, for any body, regardless of its own size.
 */
export function zoomT(
  camScale: number,
  visualR: number,
  camScaleCap = 500,
  minPx = 2,
): number {
  const currentPx = camScale * visualR;
  const maxReachablePx = camScaleCap * visualR;
  return clamp01((currentPx - minPx) / (maxReachablePx - minPx));
}
