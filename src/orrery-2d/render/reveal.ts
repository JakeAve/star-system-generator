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

/** Per-body zoom-in progress ∈ [0,1], derived from how big the body actually
 * appears on screen (camera scale × its own visual radius), not an absolute
 * camera scale — a small moon and a huge gas giant should each "feel zoomed
 * in" once THEY fill ~maxPx screen pixels, not at the same camera setting. */
export function zoomT(
  camScale: number,
  visualR: number,
  minPx = 6,
  maxPx = 70,
): number {
  const screenPx = camScale * visualR;
  return clamp01((screenPx - minPx) / (maxPx - minPx));
}
