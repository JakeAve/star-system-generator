// src/core/moons.ts — physics-driven moon & ring spec assembly (Stage A).
// Design: docs/superpowers/specs/2026-07-07-moon-generation-design.md

import type { MoonGenerationConfig } from "./types.ts";
import type { RNG } from "./rng.ts";
import { M_EARTH_IN_SOLAR } from "./generator.ts";

/** Earth's radius in AU (6378 km / 1.496e8 km) — planet-radii ↔ AU conversion. */
export const R_EARTH_IN_AU = 4.2635e-5;

/**
 * Fluid Roche limit in planet radii: 2.44 · (ρ_planet / ρ_moon)^⅓.
 * Inside this, a fluid moon shreds into rings.
 */
export function rocheLimitPlanetRadii(
  parentDensity: number,
  moonDensity: number,
): number {
  return 2.44 * Math.cbrt(parentDensity / moonDensity);
}

/** Hill radius (AU) of a planet around its star. Same formula makeMoon used inline. */
export function hillRadiusAU(
  orbitAU: number,
  massEarth: number,
  starMassSolar: number,
): number {
  return orbitAU *
    Math.cbrt((massEarth * M_EARTH_IN_SOLAR) / (3 * starMassSolar));
}

/**
 * Tidal-survival capacity f_tide ∈ [0,1] (Barnes & O'Brien 2002, linearized):
 * ramps 0→1 as a_norm = a/(M★)^⅓ runs from aMinAU to aFullAU. Scales the
 * giant moon-mass budget, irregular counts, and terrestrial/dwarf regime
 * probabilities. Rings are NOT tide-gated (they sit deep in the potential;
 * likewise inner moonlets survive where outer moons are stripped).
 */
export function tidalCapacity(
  orbitAU: number,
  starMassSolar: number,
  ramp: { aMinAU: number; aFullAU: number },
): number {
  const aNorm = orbitAU / Math.cbrt(starMassSolar);
  const f = (aNorm - ramp.aMinAU) / (ramp.aFullAU - ramp.aMinAU);
  return Math.max(0, Math.min(1, f));
}

/** Hard gate: moons/rings need r_H > hardGateRocheMultiple × Roche (room to exist). */
export function passesHardGate(
  body: { orbitAU: number; radius: number; density: number; mass: number },
  starMassSolar: number,
  mg: MoonGenerationConfig,
): boolean {
  const rocheAU =
    rocheLimitPlanetRadii(body.density, mg.rocheReferenceMoonDensity) *
    body.radius * R_EARTH_IN_AU;
  return hillRadiusAU(body.orbitAU, body.mass, starMassSolar) >
    mg.hardGateRocheMultiple * rocheAU;
}

/** Knuth Poisson sampler — fine for the mean ≲ 15 this module needs. */
export function samplePoisson(rng: RNG, mean: number): number {
  if (mean <= 0) return 0;
  const limit = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng.next();
  } while (p > limit);
  return k - 1;
}

/**
 * Sample a radius from the irregular-satellite size law N(>D) ∝ D⁻¹
 * (Bottke et al. 2010) truncated to [minRe, maxRe], by inverse CDF of the
 * D⁻² density: D = 1 / (1/Dmin − u·(1/Dmin − 1/Dmax)).
 */
export function samplePowerLawRadius(
  rng: RNG,
  minRe: number,
  maxRe: number,
): number {
  const u = rng.next();
  return 1 / (1 / minRe - u * (1 / minRe - 1 / maxRe));
}
