import { standardNormal } from "./spacing.ts";
import type { MassArchitectureConfig } from "./types.ts";
import type { RNG } from "./rng.ts";

/**
 * Draws one (μ, σ) mode from the hyper-distribution. Weights are relative
 * (normalized internally), matching the pattern of RNG.weightedPick but
 * operating on a plain array of {weight, mu, sigma} rather than {value, weight}.
 */
export function drawMassArchitectureParams(
  rng: RNG,
  cfg: MassArchitectureConfig,
): { mu: number; sigma: number } {
  const totalWeight = cfg.hyperModes.reduce((sum, m) => sum + m.weight, 0);
  let roll = rng.next() * totalWeight;
  for (const mode of cfg.hyperModes) {
    roll -= mode.weight;
    if (roll <= 0) return { mu: mode.mu, sigma: mode.sigma };
  }
  const last = cfg.hyperModes[cfg.hyperModes.length - 1];
  return { mu: last.mu, sigma: last.sigma };
}

/**
 * Builds a per-system radius sequence via a multiplicative log-radius walk:
 * log r_0 = log r0; log r_{i+1} = log r_i + N(mu, sigma). Each radius is
 * clamped to `clamp` (the rocky↔sub-Neptune continuum) — the walk continues
 * from the *clamped* log-value so it cannot run away past the small-planet
 * range. Giant radii are not produced here (see the design doc's Stage A.4,
 * deferred to a later plan).
 */
export function buildRadiusChain(
  rng: RNG,
  r0: number,
  mu: number,
  sigma: number,
  count: number,
  clamp: { min: number; max: number },
): number[] {
  const radii: number[] = [];
  let logR = Math.log(r0);
  for (let i = 0; i < count; i++) {
    if (i > 0) logR += mu + sigma * standardNormal(rng);
    const clamped = Math.min(clamp.max, Math.max(clamp.min, Math.exp(logR)));
    logR = Math.log(clamped);
    radii.push(clamped);
  }
  return radii;
}
