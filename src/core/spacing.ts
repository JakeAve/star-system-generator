import { M_EARTH_IN_SOLAR } from "./generator.ts";
import type { RNG } from "./rng.ts";

/**
 * Mutual Hill radius (AU) of two adjacent bodies. The length scale that governs
 * dynamical interactions between neighbours. Masses in Earth masses (M⊕),
 * orbits in AU, star mass in solar masses (M☉).
 */
export function mutualHillRadius(
  massInnerEarth: number,
  massOuterEarth: number,
  aInnerAU: number,
  aOuterAU: number,
  starMassSolar: number,
): number {
  const massTermSolar = (massInnerEarth + massOuterEarth) * M_EARTH_IN_SOLAR;
  return Math.cbrt(massTermSolar / (3 * starMassSolar)) *
    ((aInnerAU + aOuterAU) / 2);
}

/** One standard-normal sample (mean 0, variance 1) via Box–Muller. */
export function standardNormal(rng: RNG): number {
  // u1 ∈ (0,1] avoids log(0); rng.next() ∈ [0,1).
  const u1 = 1 - rng.next();
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Draw Δ — the dynamical spacing in mutual Hill radii between adjacent bodies —
 * from a clamped log-normal fitted to the target mean and standard deviation.
 * Guaranteed ≥ floorMutualHill (the dynamical-stability limit).
 */
export function drawDynamicalSpacing(
  rng: RNG,
  cfg: {
    floorMutualHill: number;
    meanMutualHill: number;
    sigmaMutualHill: number;
  },
): number {
  const m = cfg.meanMutualHill;
  const s = cfg.sigmaMutualHill;
  const sigmaLn = Math.sqrt(Math.log(1 + (s / m) ** 2));
  const muLn = Math.log(m) - (sigmaLn * sigmaLn) / 2;
  const draw = Math.exp(muLn + sigmaLn * standardNormal(rng));
  return Math.max(cfg.floorMutualHill, draw);
}

/**
 * Place an inner→outer-ordered sequence of body masses into orbits using
 * mutual-Hill-radius spacing. Returns orbits (AU) in the same order, strictly
 * increasing, anchored at `innerEdgeAU`. The mass *sequence* is the caller's
 * decision (Stage-A assembly); this function only converts it to spaced orbits.
 */
export function spaceOrbits(
  rng: RNG,
  massesEarth: number[],
  innerEdgeAU: number,
  starMassSolar: number,
  cfg: {
    floorMutualHill: number;
    meanMutualHill: number;
    sigmaMutualHill: number;
  },
): number[] {
  if (massesEarth.length === 0) return [];
  const orbits = [innerEdgeAU];
  for (let i = 1; i < massesEarth.length; i++) {
    const delta = drawDynamicalSpacing(rng, cfg);
    const c = Math.cbrt(
      ((massesEarth[i - 1] + massesEarth[i]) * M_EARTH_IN_SOLAR) /
        (3 * starMassSolar),
    );
    const k = Math.min(0.9, (delta * c) / 2);
    orbits.push(orbits[i - 1] * (1 + k) / (1 - k));
  }
  return orbits;
}
