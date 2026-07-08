// src/core/moons.ts — physics-driven moon & ring spec assembly (Stage A).
// Design: docs/superpowers/specs/2026-07-07-moon-generation-design.md

import type {
  GeneratorConfig,
  MoonGenerationConfig,
  MoonSpec,
  RingSpec,
} from "./types.ts";
import { ObjectType } from "./types.ts";
import type { RNG } from "./rng.ts";
import { standardNormal } from "./spacing.ts";
import {
  M_EARTH_IN_SOLAR,
  massFromRadiusDensity,
  r3,
  rsig,
} from "./generator.ts";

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

/** Ring roll for a giant. Rings are gated by the hard gate only, not f_tide. */
export function drawRings(
  rng: RNG,
  parentDensity: number,
  cfg: GeneratorConfig,
): RingSpec | undefined {
  const ringCfg = cfg.moonGeneration.rings;
  if (rng.next() >= ringCfg.probability) return undefined;
  const bright = rng.next() < ringCfg.brightFraction;
  const rocheRp = rocheLimitPlanetRadii(
    parentDensity,
    cfg.moonGeneration.ringParticleDensity,
  );
  const inner = rng.float(
    ringCfg.innerPlanetRadii.min,
    ringCfg.innerPlanetRadii.max,
  );
  const band = bright
    ? ringCfg.brightOuterRocheFraction
    : ringCfg.faintOuterRocheFraction;
  // Assumes parentDensity stays meaningfully above ~0.05: below roughly
  // 0.037-0.054 (depending on the drawn `inner`), rocheRp shrinks enough
  // that this clamp can invert to outer < inner. Unreachable today because
  // callers only pass gas-giant (density floor 0.13) / ice-giant (floor
  // 0.23) densities, both with real margin — but a future lowering of those
  // floors could silently reintroduce the inversion.
  const outer = Math.min(
    rocheRp,
    Math.max(inner + 0.2, rocheRp * rng.float(band.min, band.max)),
  );
  return {
    innerRadiusPlanetRadii: r3(inner),
    outerRadiusPlanetRadii: r3(outer),
    prominence: bright ? "bright" : "faint",
  };
}

/**
 * Small inner moons between the ring outer edge and the innermost major
 * (Saturn's ring moons / Jupiter's Metis–Thebe family). Count rides the
 * regular-system budget percentile (bigger systems → more moonlets), ±1
 * jitter. Negligible mass — NOT drawn from the regular budget. Placed on a
 * jittered geometric ladder, so orbits are strictly ordered and never collide.
 */
export function drawMoonlets(
  rng: RNG,
  budgetPercentile: number,
  ringOuterRp: number,
  innermostMajorRp: number,
  cfg: GeneratorConfig,
): MoonSpec[] {
  const mc = cfg.moonGeneration.moonlets;
  const dr = cfg.densityRanges.moon;
  const lo = ringOuterRp + 0.2;
  const hi = innermostMajorRp - 0.5;
  if (hi <= lo) return [];
  const span = mc.count.max - mc.count.min;
  let n = Math.round(mc.count.min + span * budgetPercentile) + rng.int(-1, 1);
  n = Math.max(mc.count.min, Math.min(mc.count.max, n));
  const specs: MoonSpec[] = [];
  for (let i = 0; i < n; i++) {
    // Exponent (i + jitter)/n is strictly increasing per i for jitter ∈ (0.1, 0.9).
    const aRp = lo * Math.pow(hi / lo, (i + rng.float(0.1, 0.9)) / n);
    const radius = rsig(rng.float(mc.radiusRe.min, mc.radiusRe.max));
    const density = rng.float(dr.min, dr.max);
    specs.push({
      regime: "moonlet",
      radius,
      density: r3(density),
      mass: massFromRadiusDensity(radius, density),
      orbitPlanetRadii: r3(aRp),
      eccentricity: 0,
      retrograde: false,
    });
  }
  return specs;
}

/**
 * Captured irregular tail: Poisson count scaling with Hill radius (bigger
 * capture cross-section → more survivors) and f_tide; power-law sizes;
 * wide/eccentric orbits, retrograde-biased (retrogrades are stable farther
 * out — Domingos et al. 2006). No mutual spacing: real swarms interleave.
 */
export function drawIrregulars(
  rng: RNG,
  hillAU: number,
  fTide: number,
  cfg: GeneratorConfig,
): MoonSpec[] {
  const irr = cfg.moonGeneration.irregular;
  const dr = cfg.densityRanges.moon;
  const mean = irr.poissonMeanMax * Math.min(1, hillAU / irr.hillRefAU) * fTide;
  const n = samplePoisson(rng, mean);
  const specs: MoonSpec[] = [];
  for (let i = 0; i < n; i++) {
    const retrograde = rng.next() < irr.retrogradeFraction;
    const band = retrograde ? irr.retrogradeHillRange : irr.progradeHillRange;
    const radius = rsig(
      samplePowerLawRadius(rng, irr.radiusRe.min, irr.radiusRe.max),
    );
    const density = rng.float(dr.min, dr.max);
    specs.push({
      regime: "irregular",
      radius,
      density: r3(density),
      mass: massFromRadiusDensity(radius, density),
      orbitHillFraction: r3(rng.float(band.min, band.max)),
      eccentricity: r3(rng.float(irr.eccentricity.min, irr.eccentricity.max)),
      retrograde,
    });
  }
  return specs;
}

/**
 * Terrestrial regimes. Below the Nakajima cut (1.6 R⊕): impact-moon roll
 * (one fractionally large moon, 0.5–5% of parent mass, log-uniform), else a
 * captured-moonlet roll. At/above the cut: tiny-capture roll only.
 * Probabilities scale with f_tide.
 */
export function drawTerrestrialMoons(
  rng: RNG,
  parent: { radius: number; mass: number },
  hillAU: number,
  fTide: number,
  cfg: GeneratorConfig,
): MoonSpec[] {
  const t = cfg.moonGeneration.terrestrial;
  const dr = cfg.densityRanges.moon;
  const isSmall = parent.radius < t.impactMaxParentRadiusRe;
  if (isSmall && rng.next() < t.impactProbability * fTide) {
    // Cap placement at 0.4 r_H (inside Domingos' 0.49 prograde bound).
    const maxRp = 0.4 * hillAU / (parent.radius * R_EARTH_IN_AU);
    if (maxRp < t.impactPlanetRadii.min) return [];
    const ratio = Math.pow(
      10,
      rng.float(
        Math.log10(t.impactMassRatio.min),
        Math.log10(t.impactMassRatio.max),
      ),
    );
    const mass = parent.mass * ratio;
    const density = rng.float(t.impactDensity.min, t.impactDensity.max);
    const aRp = Math.min(
      rng.float(t.impactPlanetRadii.min, t.impactPlanetRadii.max),
      maxRp,
    );
    return [{
      regime: "impact",
      radius: rsig(Math.cbrt(mass / density)),
      density: r3(density),
      mass: rsig(mass),
      orbitPlanetRadii: r3(aRp),
      eccentricity: r3(rng.float(0, t.impactEccentricityMax)),
      retrograde: false,
    }];
  }
  const p = isSmall ? t.moonletProbability : t.largeParentMoonletProbability;
  if (rng.next() < p * fTide) {
    const n = rng.int(t.moonletCount.min, t.moonletCount.max);
    const fracs = Array.from({ length: n }, () => rng.next()).sort((a, b) =>
      a - b
    );
    return fracs.map((f) => {
      const radius = rsig(
        rng.float(t.moonletRadiusRe.min, t.moonletRadiusRe.max),
      );
      const density = rng.float(dr.min, dr.max);
      return {
        regime: "moonlet" as const,
        radius,
        density: r3(density),
        mass: massFromRadiusDensity(radius, density),
        orbitPlanetRadii: r3(
          t.moonletPlanetRadii.min +
            f * (t.moonletPlanetRadii.max - t.moonletPlanetRadii.min),
        ),
        eccentricity: r3(rng.float(0, t.moonletEccentricityMax)),
        retrograde: false,
      };
    });
  }
  return [];
}

/**
 * Outer dwarf planets: Pluto–Charon binary roll (companion 5–12% of parent
 * mass at 15–20 R_p) plus circumbinary moonlets beyond it; else a plain
 * moonlet roll. Caller gates on frost line + hard gate.
 */
export function drawDwarfMoons(
  rng: RNG,
  parent: { radius: number; mass: number },
  hillAU: number,
  cfg: GeneratorConfig,
): MoonSpec[] {
  const d = cfg.moonGeneration.dwarfBinary;
  const t = cfg.moonGeneration.terrestrial;
  const dr = cfg.densityRanges.moon;
  const maxRp = 0.49 * hillAU / (parent.radius * R_EARTH_IN_AU);
  if (rng.next() < d.probability) {
    const ratio = rng.float(d.massRatio.min, d.massRatio.max);
    const mass = parent.mass * ratio;
    const density = rng.float(dr.min, dr.max);
    const aRp = Math.min(
      rng.float(d.planetRadii.min, d.planetRadii.max),
      maxRp,
    );
    const binary: MoonSpec = {
      regime: "binary",
      radius: rsig(Math.cbrt(mass / density)),
      density: r3(density),
      mass: rsig(mass),
      orbitPlanetRadii: r3(aRp),
      eccentricity: r3(rng.float(0, d.eccentricityMax)),
      retrograde: false,
    };
    const n = rng.int(
      d.circumbinaryMoonletCount.min,
      d.circumbinaryMoonletCount.max,
    );
    const moonlets: MoonSpec[] = [];
    let mult = 1;
    for (let i = 0; i < n; i++) {
      mult *= rng.float(
        d.circumbinaryOrbitMultiple.min,
        d.circumbinaryOrbitMultiple.max,
      );
      const mRp = aRp * mult;
      if (mRp > maxRp) break;
      const radius = rsig(
        rng.float(t.moonletRadiusRe.min, t.moonletRadiusRe.max),
      );
      const mDensity = rng.float(dr.min, dr.max);
      moonlets.push({
        regime: "moonlet",
        radius,
        density: r3(mDensity),
        mass: massFromRadiusDensity(radius, mDensity),
        orbitPlanetRadii: r3(mRp),
        eccentricity: r3(rng.float(0, t.moonletEccentricityMax)),
        retrograde: false,
      });
    }
    return [binary, ...moonlets];
  }
  if (rng.next() < d.moonletProbabilityNoBinary) {
    const n = rng.int(t.moonletCount.min, t.moonletCount.max);
    const fracs = Array.from({ length: n }, () => rng.next()).sort((a, b) =>
      a - b
    );
    return fracs.map((f) => {
      const radius = rsig(
        rng.float(t.moonletRadiusRe.min, t.moonletRadiusRe.max),
      );
      const density = rng.float(dr.min, dr.max);
      return {
        regime: "moonlet" as const,
        radius,
        density: r3(density),
        mass: massFromRadiusDensity(radius, density),
        orbitPlanetRadii: r3(
          t.moonletPlanetRadii.min +
            f * (t.moonletPlanetRadii.max - t.moonletPlanetRadii.min),
        ),
        eccentricity: r3(rng.float(0, t.moonletEccentricityMax)),
        retrograde: false,
      };
    });
  }
  return [];
}

/**
 * Stage A entry point: derives the full moon/ring system for one assembled
 * body from its physics + the star. Dispatches by resolved structural type;
 * giants get rings → regulars → moonlets → irregulars (in that RNG order,
 * fixed for determinism). Returns empty for star/asteroid/comet/moon types.
 */
export function assignMoonSystem(
  rng: RNG,
  body: {
    resolvedType: ObjectType;
    orbitAU: number;
    radius: number;
    density: number;
    mass: number;
  },
  starMassSolar: number,
  frostLineAU: number,
  cfg: GeneratorConfig,
): { moonSpecs: MoonSpec[]; rings?: RingSpec } {
  const mg = cfg.moonGeneration;
  const t = body.resolvedType;
  const moonHost = t === ObjectType.GasGiant || t === ObjectType.IceGiant ||
    t === ObjectType.RockyPlanet || t === ObjectType.SuperEarth ||
    t === ObjectType.SubNeptune || t === ObjectType.DwarfPlanet;
  if (!moonHost) return { moonSpecs: [] };
  if (!passesHardGate(body, starMassSolar, mg)) return { moonSpecs: [] };

  const hAU = hillRadiusAU(body.orbitAU, body.mass, starMassSolar);
  const fTide = tidalCapacity(body.orbitAU, starMassSolar, mg.tidalRamp);

  if (t === ObjectType.GasGiant || t === ObjectType.IceGiant) {
    const rings = drawRings(rng, body.density, cfg);
    if (fTide === 0) return { moonSpecs: [], ...(rings ? { rings } : {}) };
    // Fallback when no rings were rolled: recompute the ring-zone Roche limit
    // (porous ring-particle density) as a stand-in outer edge for moonlet
    // placement. Deliberately NOT the hard gate's reference-moon-density
    // Roche limit (see passesHardGate) — same function, different density
    // constant, different physical meaning; don't conflate the two.
    const ringOuterRp = rings?.outerRadiusPlanetRadii ??
      rocheLimitPlanetRadii(body.density, mg.ringParticleDensity);
    const { majors, budgetPercentile } = drawGiantRegularSystem(
      rng,
      body.mass,
      body.radius,
      hAU,
      ringOuterRp,
      fTide,
      cfg,
    );
    const innermostMajorRp = majors.length > 0
      ? majors[0].orbitPlanetRadii!
      : mg.giantRegular.innermostPlanetRadii.max;
    const moonlets = drawMoonlets(
      rng,
      budgetPercentile,
      ringOuterRp,
      innermostMajorRp,
      cfg,
    );
    const irregulars = drawIrregulars(rng, hAU, fTide, cfg);
    return {
      moonSpecs: [...moonlets, ...majors, ...irregulars],
      ...(rings ? { rings } : {}),
    };
  }

  if (t === ObjectType.DwarfPlanet) {
    if (body.orbitAU < frostLineAU) return { moonSpecs: [] };
    // Deliberately not scaled by fTide (unlike the giant/terrestrial regimes
    // above/below): dwarfs are already gated beyond the frost line, where
    // fTide is normally 1 for Sun-like stars, so the omission is a no-op in
    // the common case. It only diverges for low-mass M dwarfs whose frost
    // line sits close enough in that fTide < 1 there too.
    return { moonSpecs: drawDwarfMoons(rng, body, hAU, cfg) };
  }

  // rockyPlanet / superEarth / subNeptune
  return { moonSpecs: drawTerrestrialMoons(rng, body, hAU, fTide, cfg) };
}
