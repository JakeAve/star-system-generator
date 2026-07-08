// src/core/moons.ts — physics-driven moon & ring spec assembly (Stage A).
// Design: docs/superpowers/specs/2026-07-07-moon-generation-design.md

import type {
  GeneratorConfig,
  MoonGenerationConfig,
  MoonSpec,
} from "./types.ts";
import type { RNG } from "./rng.ts";
import { standardNormal } from "./spacing.ts";
import { M_EARTH_IN_SOLAR, r3, rsig } from "./generator.ts";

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

/** Logistic approximation of the standard-normal CDF (drives moonlet count). */
function normalPercentile(z: number): number {
  return 1 / (1 + Math.exp(-1.702 * z));
}

/**
 * Regular (disk-formed) satellite system of a giant. Draws a total-mass
 * budget (log-normal around Canup & Ward's ~1e-4 M_p, scaled by f_tide),
 * splits it Jupiter-style (3–6 comparable majors) or Saturn-style (one
 * dominant + minors), merges sub-crumbFloor shares into the largest moon,
 * then places the survivors inside-out: geometric spacing ratio drawn per
 * step, raised to an 8-mutual-Hill floor, capped at
 * min(maxPlanetRadii, maxHillFraction·r_H). Mass that would land beyond that
 * cap merges into the previously placed (outermost) moon instead of being
 * emitted there, nudging that moon's orbit outward — capped at the same
 * limit — if needed to keep the mutual-Hill floor against its own inner
 * neighbor. If even the cap can't satisfy that floor for the merged mass,
 * the residual mass is dropped from the system rather than left in an
 * unstable position.
 */
export function drawGiantRegularSystem(
  rng: RNG,
  parentMassEarth: number,
  parentRadiusRe: number,
  hillAU: number,
  ringOuterRp: number,
  fTide: number,
  cfg: GeneratorConfig,
): { majors: MoonSpec[]; budgetPercentile: number } {
  const g = cfg.moonGeneration.giantRegular;
  const dr = cfg.densityRanges.moon;
  const z = standardNormal(rng);
  const budgetPercentile = normalPercentile(z);
  const budget = parentMassEarth * g.budgetMassFractionMedian *
    Math.pow(10, g.budgetSigmaDex * z) * fTide;

  // Split the budget into moon masses.
  let masses: number[];
  if (rng.next() < g.jupiterTypeProbability) {
    const n = rng.int(g.jupiterType.count.min, g.jupiterType.count.max);
    const weights = Array.from(
      { length: n },
      () => rng.float(1, g.jupiterType.maxWeightSpread),
    );
    const total = weights.reduce((s, w) => s + w, 0);
    masses = weights.map((w) => budget * w / total);
  } else {
    const share = rng.float(
      g.saturnType.dominantShare.min,
      g.saturnType.dominantShare.max,
    );
    const n = rng.int(g.saturnType.minorCount.min, g.saturnType.minorCount.max);
    const weights = Array.from(
      { length: n },
      () => rng.float(1, g.jupiterType.maxWeightSpread),
    );
    const total = weights.reduce((s, w) => s + w, 0);
    masses = [
      budget * share,
      ...weights.map((w) => budget * (1 - share) * w / total),
    ];
  }

  // Crumb merge: shares too small to build a ≥crumbFloor moon (at the
  // densest possible draw) fold into the largest share.
  const crumbMass = g.crumbFloorRadiusRe ** 3 * dr.max;
  masses.sort((a, b) => b - a);
  while (masses.length > 1 && masses[masses.length - 1] < crumbMass) {
    masses[0] += masses.pop()!;
  }
  if (masses[0] < crumbMass) return { majors: [], budgetPercentile };

  // Real systems aren't mass-ordered (Ganymede is 3rd of 4) — shuffle
  // before inside-out placement.
  rng.shuffle(masses);

  const maxRp = Math.min(
    g.maxPlanetRadii,
    g.maxHillFraction * hillAU / (parentRadiusRe * R_EARTH_IN_AU),
  );
  const majors: MoonSpec[] = [];
  let aRp = Math.max(
    rng.float(g.innermostPlanetRadii.min, g.innermostPlanetRadii.max),
    ringOuterRp + 0.5,
  );
  for (const m of masses) {
    if (majors.length > 0) {
      const prev = majors[majors.length - 1];
      aRp = prev.orbitPlanetRadii! *
        rng.float(g.spacingRatio.min, g.spacingRatio.max);
      // Mutual-Hill floor between adjacent majors (parent mass in M⊕).
      const c = Math.cbrt((prev.mass + m) / (3 * parentMassEarth));
      const kFloor = (g.mutualHillFloor * c) / 2;
      const minRp = prev.orbitPlanetRadii! * (1 + kFloor) / (1 - kFloor);
      if (aRp < minRp) aRp = minRp;
    }
    if (aRp > maxRp) {
      // Out of stable room: fold remaining mass into the outermost moon,
      // unless doing so would need more mutual-Hill clearance from its
      // inner neighbor than the cap leaves room for — then the residual
      // mass has nowhere stable to go and is dropped from the system.
      if (majors.length > 0) {
        const last = majors[majors.length - 1];
        const mergedMass = rsig(last.mass + m);
        if (majors.length > 1) {
          const inner = majors[majors.length - 2];
          const c = Math.cbrt(
            (inner.mass + mergedMass) / (3 * parentMassEarth),
          );
          const kFloor = (g.mutualHillFloor * c) / 2;
          const minRp = inner.orbitPlanetRadii! * (1 + kFloor) / (1 - kFloor);
          if (minRp > maxRp) continue;
          if (last.orbitPlanetRadii! < minRp) {
            last.orbitPlanetRadii = Math.min(r3(minRp), maxRp);
          }
        }
        last.mass = mergedMass;
        last.radius = rsig(Math.cbrt(last.mass / last.density));
      }
      continue;
    }
    const density = rng.float(dr.min, dr.max);
    const radius = rsig(Math.cbrt(m / density));
    majors.push({
      regime: "regular",
      radius,
      density: r3(density),
      mass: rsig(m),
      orbitPlanetRadii: Math.min(r3(aRp), maxRp),
      eccentricity: r3(rng.rayleigh(g.eccentricity.sigma, g.eccentricity.max)),
      retrograde: false,
    });
  }
  return { majors, budgetPercentile };
}
