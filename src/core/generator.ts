// system-seeder-2/generator.ts

import {
  type ArchetypeProfile,
  type CelestialObject,
  ClimateClass,
  type DeepPartial,
  type EccentricitySpec,
  type GeneratorConfig,
  type MigrationArchetype,
  ObjectType,
  Resource,
  type ResourceDeposit,
  type ResourceWeights,
  type SolarSystem,
  type SpectralType,
  type Star,
} from "./types.ts";
import {
  classifyStructural,
  climateClassFor,
  equilibriumTempK,
} from "./classify.ts";
import { generateName, resetNameCounter, RNG } from "./rng.ts";
import { pickArchetypeWeights } from "./config.ts";
import { resolveConfig } from "./config-merge.ts";
import { nextSpacedOrbit, routeAroundReservedOrbits } from "./spacing.ts";
import {
  buildRadiusChain,
  drawMassArchitectureParams,
} from "./massArchitecture.ts";

// ── Helpers ───────────────────────────────────────────────────────────────────

// nextId is created as a closure inside generateSolarSystem; builder functions
// receive it as a parameter so there is no module-level mutable state.

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}
export function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function drawEccentricity(rng: RNG, spec: EccentricitySpec): number {
  return "sigma" in spec
    ? rng.rayleigh(spec.sigma, spec.max)
    : rng.float(spec.min, spec.max);
}

/**
 * Round to `sig` significant figures at any magnitude (scale-invariant; 0 → 0).
 * Used for radius and derived mass, which span ~1e-13 to ~530; fixed-decimal
 * rounding (r2/r3) would flatten small bodies to zero.
 */
export function rsig(n: number, sig = 4): number {
  return n === 0 ? 0 : Number(n.toPrecision(sig));
}

/** Earth-relative mass (M⊕) from Earth radii (R⊕) and Earth-relative density. */
export function massFromRadiusDensity(radius: number, density: number): number {
  return rsig(density * radius ** 3);
}

/** M⊕ expressed in M☉ — used for moon Kepler calculations. */
export const M_EARTH_IN_SOLAR = 3.003e-6;

/** Equilibrium temp + climate band for a body at `orbitAU` around the star. */
function climateAt(
  orbitAU: number,
  luminosity: number,
  config: GeneratorConfig,
): { equilibriumTempK: number; climateClass: ClimateClass } {
  const tEqK = equilibriumTempK(luminosity, orbitAU, config.climate);
  return {
    equilibriumTempK: r2(tEqK),
    climateClass: climateClassFor(tEqK, config.climate),
  };
}

// ── Settlement cap ────────────────────────────────────────────────────────────

export function settlementCap(
  type: ObjectType,
  radius: number,
  config: GeneratorConfig,
  parentOrbitAU: number,
  frostLineAU: number,
): number {
  const sc = config.settlementConfig;
  if (type === ObjectType.GasGiant) return sc.gasGiant.cap!;
  if (type === ObjectType.IceGiant) return sc.iceGiant.cap!;
  if (type === ObjectType.Asteroid) return sc.asteroid.cap!;
  if (type === ObjectType.Moon) {
    const entry = parentOrbitAU >= frostLineAU ? sc.moonOuter : sc.moonInner;
    return Math.max(entry.min!, Math.floor(radius * entry.radiusMultiplier!));
  }
  if (type === ObjectType.DwarfPlanet) {
    const e = sc.dwarfPlanet;
    return Math.max(e.min!, Math.floor(radius * e.radiusMultiplier!));
  }
  // Comets set their own cap in makeComet via rng.int — settlementCap is not called for them
  if (type === ObjectType.Comet) {
    throw new Error(
      "settlementCap: comets set their own cap via rng.int in makeComet",
    );
  }
  // rockyPlanet
  const e = sc.rockyPlanet;
  return Math.max(e.min!, Math.floor(radius * e.radiusMultiplier!));
}

// ── Deposit generation ────────────────────────────────────────────────────────

export function generateDeposits(
  rng: RNG,
  type: ObjectType,
  config: GeneratorConfig,
  orbitAU: number,
  frostLineAU: number,
  waterBonus: number = 0,
): ResourceDeposit[] {
  const isOuter = orbitAU >= frostLineAU;
  const base = config.resourceWeights[type];

  // Build effective weights: base × frost-line multiplier
  const effectiveWeights: ResourceWeights = {} as ResourceWeights;
  for (const resource of Object.values(Resource)) {
    const mult = config.frostLineMultipliers[resource];
    let w = base[resource] * (isOuter ? mult.outer : mult.inner);
    if (resource === Resource.Water && waterBonus > 0) w += waterBonus * 2;
    effectiveWeights[resource] = w;
  }

  const count = rng.int(
    config.depositsPerObject.min,
    config.depositsPerObject.max,
  );
  const candidates = Object.values(Resource).filter((r) =>
    effectiveWeights[r] > 0
  );
  const chosen = new Set<Resource>();

  while (chosen.size < Math.min(count, candidates.length)) {
    const options = candidates
      .filter((r) => !chosen.has(r))
      .map((r) => ({ value: r, weight: effectiveWeights[r] }));
    if (options.length === 0) break;
    chosen.add(rng.weightedPick(options));
  }

  return [...chosen].map((resource) => {
    const isRich = rng.next() < config.richDepositChance;
    let abundance = isRich ? rng.float(0.65, 1.0) : rng.float(0.05, 0.60);
    if (resource === Resource.Water && waterBonus > 0) {
      abundance = Math.min(1.0, abundance + waterBonus);
    }
    return {
      resource,
      abundance: r2(abundance),
      confidence: 0,
    };
  });
}

// ── Star generator ────────────────────────────────────────────────────────────

function generateStar(
  rng: RNG,
  config: GeneratorConfig,
  nextId: () => string,
): Star {
  const spectralType = rng.weightedPick(config.starWeights);
  const [luMin, luMax] = config.starLuminosity[spectralType];
  const [mMin, mMax] = config.starMass[spectralType];
  const [rMin, rMax] = config.starRadius[spectralType];
  const luminosity = rng.float(luMin, luMax);
  return {
    id: nextId(),
    type: ObjectType.Star,
    name: `${spectralType}-type Star`,
    spectralType,
    luminosity: r2(luminosity),
    habitableZoneAU: r2(Math.sqrt(luminosity)),
    mass: r2(rng.float(mMin, mMax)),
    radius: r2(rng.float(rMin, rMax)),
    orbitRadius: 0,
    orbitPeriod: 0,
    eccentricity: 0,
    orbitalPhase: 0,
    periapsisAngle: 0,
    retrograde: false,
    rotationPeriodDays: 0,
    tidallyLocked: false,
    equilibriumTempK: 0,
    climateClass: ClimateClass.None,
    settlementCap: 0,
    deposits: [],
    moons: [],
    knownAtStart: true,
  };
}

// ── Moon builder ──────────────────────────────────────────────────────────────

export function makeMoon(
  rng: RNG,
  nextId: () => string,
  index: number,
  parentId: string,
  parentOrbitAU: number,
  parentMass: number,
  starMass: number,
  config: GeneratorConfig,
  frostLineAU: number,
  captureProbability: number,
  starLuminosity: number,
): CelestialObject {
  const captured = rng.next() < captureProbability;
  const rr = config.radiusRanges.moon;
  const dr = config.densityRanges.moon;
  const radius = rsig(rng.float(rr.min, rr.max));
  const mass = massFromRadiusDensity(radius, rng.float(dr.min, dr.max));
  const eccRange = captured
    ? config.capturedMoonEccentricity
    : config.eccentricityDefaults[ObjectType.Moon];
  // Hill sphere radius in AU; moons are stable within ~0.5 r_H
  const hillSphereAU = parentOrbitAU *
    Math.cbrt((parentMass * M_EARTH_IN_SOLAR) / (3 * starMass));
  const hillRange = captured
    ? config.capturedMoonHillRange
    : config.regularMoonHillRange;
  const moonOrbitAU = hillSphereAU *
    rng.float(hillRange.min, hillRange.max);
  // Kepler's third law for moon orbiting parent planet
  const orbitPeriod = Math.max(
    1,
    Math.round(
      Math.sqrt(moonOrbitAU ** 3 / (parentMass * M_EARTH_IN_SOLAR)) * 365.25,
    ),
  );
  const tidallyLocked = orbitPeriod < config.tidalLockThresholdDays.moon;
  const rotationPeriodDays = tidallyLocked ? orbitPeriod : r2(
    rng.float(
      config.rotationPeriodDays.moon.min,
      config.rotationPeriodDays.moon.max,
    ),
  );

  return {
    id: nextId(),
    name: generateName(rng, ObjectType.Moon, index),
    type: ObjectType.Moon,
    orbitRadius: rsig(moonOrbitAU),
    orbitPeriod,
    eccentricity: r3(drawEccentricity(rng, eccRange)),
    radius,
    mass,
    settlementCap: settlementCap(
      ObjectType.Moon,
      radius,
      config,
      parentOrbitAU,
      frostLineAU,
    ),
    deposits: generateDeposits(
      rng,
      ObjectType.Moon,
      config,
      parentOrbitAU,
      frostLineAU,
    ),
    moons: [],
    parentId,
    knownAtStart: false,
    // Only emit the key when true; an explicit `undefined` value would be
    // dropped by JSON.stringify, breaking round-trip equality (the in-memory
    // object would carry the key while the parsed copy would not).
    ...(captured ? { capturedMoon: true } : {}),
    orbitalPhase: r2(rng.float(0, 1)),
    periapsisAngle: r3(rng.float(0, Math.PI * 2)),
    retrograde: captured ? rng.next() < config.capturedMoonRetrograde : false,
    rotationPeriodDays,
    tidallyLocked,
    ...climateAt(parentOrbitAU, starLuminosity, config),
  };
}

// ── Terrestrial builder (rocky ↔ sub-Neptune continuum) ───────────────────────

/** Biased draw in [min,max]: bias>1 skews toward min, bias<1 toward max. */
function biasedFloat(rng: RNG, min: number, max: number, bias: number): number {
  return min + (max - min) * Math.pow(rng.next(), bias);
}

/**
 * Everything Stage A (assembly) decides about one body before Stage B
 * (the builder) runs. Builders receive a BodySpec instead of drawing their
 * own orbit/physics — see docs/superpowers/specs/2026-06-30-emergent-mass-architecture-spacing-design.md.
 */
export interface BodySpec {
  population: "terrestrial" | "gasGiant" | "iceGiant" | "asteroid" | "comet";
  /** Final structural/object type — decided in Stage A (classifyStructural or the dwarf roll). */
  resolvedType: ObjectType;
  orbitAU: number;
  radius: number;
  density: number;
  mass: number;
  eccentricity: number;
  retrograde: boolean;
  moonCount: number;
  captureProbability: number;
  knownAtStart: boolean;
  waterBonus: number;
  /** Per-population naming index, assigned in Stage A in creation order. */
  index: number;
}

/**
 * Draws radius/density/mass (and, where the builder decides it inline today,
 * the resolved ObjectType) for one body, in the exact RNG-call order the
 * current inline builder code uses. This is the physics half of what will
 * become Stage A; it does not draw orbit, eccentricity, retrograde, moon
 * count, or the dwarf-planet roll — those stay at the call site until Task 5.
 */
export function drawBodyPhysics(
  rng: RNG,
  population: BodySpec["population"],
  orbitAU: number,
  config: GeneratorConfig,
  starLuminosity: number,
): { radius: number; density: number; mass: number; resolvedType: ObjectType } {
  if (population === "terrestrial") {
    const em = config.envelopeModel;
    const tempK = equilibriumTempK(starLuminosity, orbitAU, config.climate);
    const pEnvelope = em.floor +
      (em.ceil - em.floor) /
        (1 + Math.exp((tempK - em.tMidK) / em.tWidthK));
    const enveloped = rng.next() < pEnvelope;
    const band = enveloped ? em.enveloped : em.rocky;
    const radius = enveloped
      ? rsig(rng.float(band.radius.min, band.radius.max))
      : rsig(
        biasedFloat(rng, band.radius.min, band.radius.max, em.rocky.radiusBias),
      );
    const density = rng.float(band.density.min, band.density.max);
    const mass = massFromRadiusDensity(radius, density);
    const resolvedType = classifyStructural(
      radius,
      density,
      config.planetClass,
    );
    return { radius, density, mass, resolvedType };
  }
  if (population === "gasGiant") {
    const rr = config.radiusRanges.gasGiant;
    const dr = config.densityRanges.gasGiant;
    const radius = rsig(rng.float(rr.min, rr.max));
    const density = rng.float(dr.min, dr.max);
    const mass = massFromRadiusDensity(radius, density);
    const resolvedType = classifyStructural(
      radius,
      density,
      config.planetClass,
    );
    return { radius, density, mass, resolvedType };
  }
  if (population === "iceGiant") {
    const rr = config.radiusRanges.iceGiant;
    const dr = config.densityRanges.iceGiant;
    const radius = rsig(rng.float(rr.min, rr.max));
    const density = rng.float(dr.min, dr.max);
    const mass = massFromRadiusDensity(radius, density);
    const resolvedType = classifyStructural(
      radius,
      density,
      config.planetClass,
    );
    return { radius, density, mass, resolvedType };
  }
  if (population === "asteroid") {
    const rr = config.radiusRanges.asteroid;
    const dr = config.densityRanges.asteroid;
    const radius = rsig(rng.float(rr.min, rr.max));
    const density = rng.float(dr.min, dr.max);
    const mass = massFromRadiusDensity(radius, density);
    return { radius, density, mass, resolvedType: ObjectType.Asteroid };
  }
  // comet
  const rr = config.radiusRanges.comet;
  const dr = config.densityRanges.comet;
  const radius = rsig(rng.float(rr.min, rr.max));
  const density = rng.float(dr.min, dr.max);
  const mass = massFromRadiusDensity(radius, density);
  return { radius, density, mass, resolvedType: ObjectType.Comet };
}

/**
 * Draws radius/density/mass and resolves Asteroid vs DwarfPlanet via a
 * dwarf-planet promotion roll — reuses the exact band-selection pattern the
 * old per-archetype asteroid GenerationSlot used (radiusRanges.dwarfPlanet/
 * densityRanges.dwarfPlanet vs. .asteroid). Used by placeBeltsInGaps, since
 * belts are no longer generated from a slot with its own dwarfPlanetChance.
 */
export function drawAsteroidOrDwarfPhysics(
  rng: RNG,
  config: GeneratorConfig,
  dwarfPlanetChance: number,
): {
  radius: number;
  density: number;
  mass: number;
  resolvedType: ObjectType.Asteroid | ObjectType.DwarfPlanet;
} {
  const isDwarf = rng.next() < dwarfPlanetChance;
  const resolvedType = isDwarf ? ObjectType.DwarfPlanet : ObjectType.Asteroid;
  const rr = isDwarf
    ? config.radiusRanges.dwarfPlanet
    : config.radiusRanges.asteroid;
  const dr = isDwarf
    ? config.densityRanges.dwarfPlanet
    : config.densityRanges.asteroid;
  const radius = rsig(rng.float(rr.min, rr.max));
  const density = rng.float(dr.min, dr.max);
  const mass = massFromRadiusDensity(radius, density);
  return { radius, density, mass, resolvedType };
}

/**
 * Draws density/mass/resolvedType for a terrestrial planet whose radius is
 * already fixed (by the mass-architecture chain). Reuses the Axis-1
 * insolation/envelope model, but the insolation anchor is `anchorOrbitAU` —
 * the inner neighbour's already-placed orbit, not this planet's own orbit —
 * so mass can be decided before the spacing pass has placed this planet
 * (see design doc §"Composition & mass per planet" for why).
 */
export function drawTerrestrialComposition(
  rng: RNG,
  radius: number,
  anchorOrbitAU: number,
  config: GeneratorConfig,
  starLuminosity: number,
): { density: number; mass: number; resolvedType: ObjectType } {
  const em = config.envelopeModel;
  const tempK = equilibriumTempK(starLuminosity, anchorOrbitAU, config.climate);
  const pEnvelope = em.floor +
    (em.ceil - em.floor) / (1 + Math.exp((tempK - em.tMidK) / em.tWidthK));
  const enveloped = rng.next() < pEnvelope;
  const band = enveloped ? em.enveloped : em.rocky;
  const density = rng.float(band.density.min, band.density.max);
  const mass = massFromRadiusDensity(radius, density);
  const resolvedType = classifyStructural(radius, density, config.planetClass);
  return { density, mass, resolvedType };
}

/**
 * Stage A.1/A.2/A.3/A.5 (design doc): draws the system-wide terrestrial
 * base sequence — inner edge, planet count, a (μ,σ) radius chain, and
 * composition+orbit interleaved inside-out (composition for planet i is
 * anchored on planet i-1's already-placed orbit; that orbit and planet i's
 * mass then feed nextSpacedOrbit to place planet i's own orbit). Does not
 * apply archetype-specific eccentricity/retrograde/moon/water overrides —
 * the caller (assembleBodySpecs) applies those uniformly across the
 * returned sequence. Returns [] if the star's count draw is 0.
 */
export function assembleBaseSequence(
  rng: RNG,
  star: Star,
  cfg: GeneratorConfig,
  reservedOrbits: { orbitAU: number; mass: number }[] = [],
): BodySpec[] {
  const bs = cfg.baseSequence;
  const countRange = bs.countRangeBySpectralType[star.spectralType];
  const count = rng.int(countRange.min, countRange.max);
  if (count === 0) return [];

  const innerEdgeAU =
    rng.float(bs.innerEdgeHzRange.min, bs.innerEdgeHzRange.max) *
    star.habitableZoneAU;
  const ma = bs.massArchitecture;
  const { mu, sigma } = drawMassArchitectureParams(rng, ma);
  const r0 = rng.float(ma.baseRadiusRange.min, ma.baseRadiusRange.max);
  const radii = buildRadiusChain(rng, r0, mu, sigma, count, ma.radiusClamp);

  const specs: BodySpec[] = [];
  let orbitAU = innerEdgeAU;
  let prevMass = 0;
  for (let i = 0; i < count; i++) {
    const anchorAU = i === 0 ? orbitAU : orbitAU;
    const comp = drawTerrestrialComposition(
      rng,
      radii[i],
      anchorAU,
      cfg,
      star.luminosity,
    );
    if (i > 0) {
      orbitAU = nextSpacedOrbit(
        rng,
        prevMass,
        comp.mass,
        orbitAU,
        star.mass,
        cfg.dynamicalSpacing,
      );
      if (reservedOrbits.length > 0) {
        orbitAU = routeAroundReservedOrbits(
          rng,
          orbitAU,
          comp.mass,
          star.mass,
          reservedOrbits,
          cfg.dynamicalSpacing,
        );
      }
    }
    const ecc = r3(
      drawEccentricity(rng, cfg.eccentricityDefaults[ObjectType.RockyPlanet]),
    );
    const retrograde =
      rng.next() < cfg.retrogradeDefaults[ObjectType.RockyPlanet];
    specs.push({
      population: "terrestrial",
      resolvedType: comp.resolvedType,
      orbitAU,
      radius: radii[i],
      density: comp.density,
      mass: comp.mass,
      eccentricity: ecc,
      retrograde,
      moonCount: 0,
      captureProbability:
        cfg.captureProbabilityDefaults[ObjectType.RockyPlanet],
      knownAtStart: false,
      waterBonus: 0,
      index: i,
    });
    prevMass = comp.mass;
  }
  return specs;
}

/**
 * Stage A: draws every RNG value each body in this archetype's slots needs —
 * orbit placement, eccentricity, retrograde, moon count, capture probability,
 * the dwarf-planet roll, and physics — producing an ordered BodySpec[] in
 * slot-iteration order (inner slots first, matching the pre-refactor loop).
 * Does not sort by orbitAU; the final sort still happens once, after Stage B,
 * in generateSolarSystem.
 */
export function assembleBodySpecs(
  rng: RNG,
  star: Star,
  profile: ArchetypeProfile,
  cfg: GeneratorConfig,
  // deno-lint-ignore no-unused-vars
  frostLineAU: number,
): BodySpec[] {
  const specs: BodySpec[] = [];
  let asteroidIdx = 0;
  let planetIdx = 0;
  let giantIdx = 0;
  let iceGiantIdx = 0;
  let cometIdx = 0;

  const overrides = profile.baseSequenceOverrides ?? {};
  const moonsRange = overrides.moonsRange ?? { min: 0, max: 0 };
  const waterBonus = overrides.waterBonus ?? 0;
  let knownRemainingBase = overrides.knownCount ?? 0;

  const baseSpecs = assembleBaseSequence(rng, star, cfg).map((spec) => {
    const isKnown = knownRemainingBase > 0;
    if (isKnown) knownRemainingBase--;
    return {
      ...spec,
      moonCount: rng.int(moonsRange.min, moonsRange.max),
      waterBonus,
      knownAtStart: isKnown,
      index: planetIdx++,
    };
  });
  specs.push(...baseSpecs);

  for (const slot of profile.slots) {
    if (slot.probability !== undefined && rng.next() > slot.probability) {
      continue;
    }

    const count = rng.int(slot.countRange.min, slot.countRange.max);
    let knownRemaining = slot.knownCount ?? 0;

    for (let i = 0; i < count; i++) {
      const hz = star.habitableZoneAU;

      const orbitAU = rng.float(slot.auRange.min * hz, slot.auRange.max * hz);

      const effectiveType = slot.objectType === "terrestrial"
        ? ObjectType.RockyPlanet
        : slot.objectType;

      const isKnown = knownRemaining > 0;
      if (isKnown) knownRemaining--;

      const eccSpec = slot.eccentricityRange ??
        cfg.eccentricityDefaults[effectiveType];
      const ecc = r3(drawEccentricity(rng, eccSpec));
      const retroProb = slot.retrogradeProbability ??
        cfg.retrogradeDefaults[effectiveType];
      const retrograde = rng.next() < retroProb;
      const moonCount = slot.moonsRange
        ? rng.int(slot.moonsRange.min, slot.moonsRange.max)
        : 0;
      const captureProb = slot.captureProbability ??
        (slot.capturedMoons
          ? 1.0
          : cfg.captureProbabilityDefaults[effectiveType]);
      const waterBonus = slot.waterBonus ?? 0;

      let population: BodySpec["population"];
      let resolvedType: ObjectType;
      let radius: number;
      let density: number;
      let mass: number;
      let index: number;

      if (
        effectiveType === ObjectType.Asteroid ||
        effectiveType === ObjectType.DwarfPlanet
      ) {
        population = "asteroid";
        const isDwarf = rng.next() < (slot.dwarfPlanetChance ?? 0);
        resolvedType = isDwarf ? ObjectType.DwarfPlanet : ObjectType.Asteroid;
        const rr = isDwarf
          ? cfg.radiusRanges.dwarfPlanet
          : cfg.radiusRanges.asteroid;
        const dr = isDwarf
          ? cfg.densityRanges.dwarfPlanet
          : cfg.densityRanges.asteroid;
        radius = rsig(rng.float(rr.min, rr.max));
        density = rng.float(dr.min, dr.max);
        mass = massFromRadiusDensity(radius, density);
        index = asteroidIdx++;
      } else if (effectiveType === ObjectType.GasGiant) {
        population = "gasGiant";
        const physics = drawBodyPhysics(
          rng,
          "gasGiant",
          orbitAU,
          cfg,
          star.luminosity,
        );
        radius = physics.radius;
        density = physics.density;
        mass = physics.mass;
        resolvedType = physics.resolvedType;
        index = giantIdx++;
      } else if (effectiveType === ObjectType.IceGiant) {
        population = "iceGiant";
        const physics = drawBodyPhysics(
          rng,
          "iceGiant",
          orbitAU,
          cfg,
          star.luminosity,
        );
        radius = physics.radius;
        density = physics.density;
        mass = physics.mass;
        resolvedType = physics.resolvedType;
        index = iceGiantIdx++;
      } else if (effectiveType === ObjectType.Comet) {
        population = "comet";
        const physics = drawBodyPhysics(
          rng,
          "comet",
          orbitAU,
          cfg,
          star.luminosity,
        );
        radius = physics.radius;
        density = physics.density;
        mass = physics.mass;
        resolvedType = physics.resolvedType;
        index = cometIdx++;
      } else {
        throw new Error(`Unhandled slot objectType: ${slot.objectType}`);
      }

      specs.push({
        population,
        resolvedType,
        orbitAU,
        radius,
        density,
        mass,
        eccentricity: ecc,
        retrograde,
        moonCount,
        captureProbability: captureProb,
        knownAtStart: isKnown,
        waterBonus,
        index,
      });
    }
  }

  return specs;
}

export function makeTerrestrial(
  rng: RNG,
  nextId: () => string,
  orbitAU: number,
  index: number,
  eccentricity: number,
  moonCount: number,
  captureProbability: number,
  config: GeneratorConfig,
  frostLineAU: number,
  starMass: number,
  luminosity: number,
  radius: number,
  // deno-lint-ignore no-unused-vars
  density: number,
  mass: number,
  type: ObjectType,
): CelestialObject {
  const id = nextId();
  const tempK = equilibriumTempK(luminosity, orbitAU, config.climate);

  const orbitPeriod = Math.max(
    1,
    Math.round(Math.sqrt(orbitAU ** 3 / starMass) * 365),
  );
  const tidallyLocked = orbitPeriod < config.tidalLockThresholdDays.planet;
  const rotationPeriodDays = tidallyLocked ? orbitPeriod : r2(
    rng.float(
      config.rotationPeriodDays.rockyPlanet.min,
      config.rotationPeriodDays.rockyPlanet.max,
    ),
  );

  return {
    id,
    name: generateName(rng, type, index),
    type,
    orbitRadius: r2(orbitAU),
    orbitPeriod,
    eccentricity,
    radius,
    mass,
    equilibriumTempK: rsig(tempK),
    climateClass: climateClassFor(tempK, config.climate),
    settlementCap: settlementCap(type, radius, config, 0, frostLineAU),
    deposits: generateDeposits(rng, type, config, orbitAU, frostLineAU),
    moons: Array.from(
      { length: moonCount },
      (_, i) =>
        makeMoon(
          rng,
          nextId,
          i,
          id,
          orbitAU,
          mass,
          starMass,
          config,
          frostLineAU,
          captureProbability,
          luminosity,
        ),
    ),
    knownAtStart: false,
    orbitalPhase: r2(rng.float(0, 1)),
    periapsisAngle: r3(rng.float(0, Math.PI * 2)),
    retrograde: false,
    rotationPeriodDays,
    tidallyLocked,
  };
}

// ── Gas giant builder ─────────────────────────────────────────────────────────

function makeGasGiant(
  rng: RNG,
  nextId: () => string,
  orbitAU: number,
  index: number,
  eccentricity: number,
  moonCount: number,
  captureProbability: number,
  config: GeneratorConfig,
  frostLineAU: number,
  starMass: number,
  starLuminosity: number,
  radius: number,
  // deno-lint-ignore no-unused-vars
  density: number,
  mass: number,
  type: ObjectType,
): CelestialObject {
  const id = nextId();
  const orbitPeriod = Math.max(
    1,
    Math.round(Math.sqrt(orbitAU ** 3 / starMass) * 365),
  );
  const tidallyLocked = orbitPeriod < config.tidalLockThresholdDays.planet;
  const rotationPeriodDays = tidallyLocked ? orbitPeriod : r2(
    rng.float(
      config.rotationPeriodDays.gasGiant.min,
      config.rotationPeriodDays.gasGiant.max,
    ),
  );

  return {
    id,
    name: generateName(rng, type, index),
    type,
    orbitRadius: r2(orbitAU),
    orbitPeriod,
    eccentricity,
    radius,
    mass,
    settlementCap: settlementCap(
      type,
      radius,
      config,
      0,
      frostLineAU,
    ),
    deposits: generateDeposits(
      rng,
      type,
      config,
      orbitAU,
      frostLineAU,
    ),
    moons: Array.from(
      { length: moonCount },
      (_, i) =>
        makeMoon(
          rng,
          nextId,
          i,
          id,
          orbitAU,
          mass,
          starMass,
          config,
          frostLineAU,
          captureProbability,
          starLuminosity,
        ),
    ),
    knownAtStart: false,
    orbitalPhase: r2(rng.float(0, 1)),
    periapsisAngle: r3(rng.float(0, Math.PI * 2)),
    retrograde: false,
    rotationPeriodDays,
    tidallyLocked,
    ...climateAt(orbitAU, starLuminosity, config),
  };
}

// ── Ice giant builder ─────────────────────────────────────────────────────────

function makeIceGiant(
  rng: RNG,
  nextId: () => string,
  orbitAU: number,
  index: number,
  eccentricity: number,
  moonCount: number,
  captureProbability: number,
  config: GeneratorConfig,
  frostLineAU: number,
  starMass: number,
  starLuminosity: number,
  radius: number,
  // deno-lint-ignore no-unused-vars
  density: number,
  mass: number,
  type: ObjectType,
): CelestialObject {
  const id = nextId();
  const orbitPeriod = Math.max(
    1,
    Math.round(Math.sqrt(orbitAU ** 3 / starMass) * 365),
  );
  const tidallyLocked = orbitPeriod < config.tidalLockThresholdDays.planet;
  const rotationPeriodDays = tidallyLocked ? orbitPeriod : r2(
    rng.float(
      config.rotationPeriodDays.iceGiant.min,
      config.rotationPeriodDays.iceGiant.max,
    ),
  );

  return {
    id,
    name: generateName(rng, type, index),
    type,
    orbitRadius: r2(orbitAU),
    orbitPeriod,
    eccentricity,
    radius,
    mass,
    settlementCap: settlementCap(
      type,
      radius,
      config,
      0,
      frostLineAU,
    ),
    deposits: generateDeposits(
      rng,
      type,
      config,
      orbitAU,
      frostLineAU,
    ),
    moons: Array.from(
      { length: moonCount },
      (_, i) =>
        makeMoon(
          rng,
          nextId,
          i,
          id,
          orbitAU,
          mass,
          starMass,
          config,
          frostLineAU,
          captureProbability,
          starLuminosity,
        ),
    ),
    knownAtStart: false,
    orbitalPhase: r2(rng.float(0, 1)),
    periapsisAngle: r3(rng.float(0, Math.PI * 2)),
    retrograde: false,
    rotationPeriodDays,
    tidallyLocked,
    ...climateAt(orbitAU, starLuminosity, config),
  };
}

// ── Asteroid / dwarf planet builder ──────────────────────────────────────────

function makeAsteroid(
  rng: RNG,
  nextId: () => string,
  type: ObjectType.Asteroid | ObjectType.DwarfPlanet,
  orbitAU: number,
  index: number,
  eccentricity: number,
  config: GeneratorConfig,
  frostLineAU: number,
  starMass: number,
  starLuminosity: number,
  radius: number,
  mass: number,
): CelestialObject {
  const rotRange = type === ObjectType.DwarfPlanet
    ? config.rotationPeriodDays.dwarfPlanet
    : config.rotationPeriodDays.asteroid;

  return {
    id: nextId(),
    name: generateName(rng, type, index),
    type,
    orbitRadius: r2(orbitAU),
    orbitPeriod: Math.max(
      1,
      Math.round(Math.sqrt(orbitAU ** 3 / starMass) * 365),
    ),
    eccentricity,
    radius,
    mass,
    settlementCap: settlementCap(type, radius, config, 0, frostLineAU),
    deposits: generateDeposits(rng, type, config, orbitAU, frostLineAU),
    moons: [],
    knownAtStart: false,
    orbitalPhase: r2(rng.float(0, 1)),
    periapsisAngle: r3(rng.float(0, Math.PI * 2)),
    retrograde: false,
    rotationPeriodDays: r2(rng.float(rotRange.min, rotRange.max)),
    tidallyLocked: false,
    ...climateAt(orbitAU, starLuminosity, config),
  };
}

// ── Comet builder ─────────────────────────────────────────────────────────────

function makeComet(
  rng: RNG,
  nextId: () => string,
  orbitAU: number,
  index: number,
  eccentricity: number,
  config: GeneratorConfig,
  frostLineAU: number,
  starMass: number,
  starLuminosity: number,
  radius: number,
  mass: number,
): CelestialObject {
  const rotRange = config.rotationPeriodDays.comet;

  return {
    id: nextId(),
    name: generateName(rng, ObjectType.Comet, index),
    type: ObjectType.Comet,
    orbitRadius: r2(orbitAU),
    orbitPeriod: Math.max(
      1,
      Math.round(Math.sqrt(orbitAU ** 3 / starMass) * 365),
    ),
    eccentricity,
    radius,
    mass,
    settlementCap: rng.int(
      config.settlementConfig.comet.min!,
      config.settlementConfig.comet.max!,
    ),
    deposits: generateDeposits(
      rng,
      ObjectType.Comet,
      config,
      orbitAU,
      frostLineAU,
    ),
    moons: [],
    knownAtStart: false,
    orbitalPhase: r2(rng.float(0, 1)),
    periapsisAngle: r3(rng.float(0, Math.PI * 2)),
    retrograde: false,
    rotationPeriodDays: r2(rng.float(rotRange.min, rotRange.max)),
    tidallyLocked: false,
    ...climateAt(orbitAU, starLuminosity, config),
  };
}

// ── Archetype picker ──────────────────────────────────────────────────────────

function pickArchetype(
  rng: RNG,
  spectralType: SpectralType,
): MigrationArchetype {
  return rng.weightedPick(pickArchetypeWeights(spectralType));
}

// ── Main generator ────────────────────────────────────────────────────────────

export function generateSolarSystem(
  config: DeepPartial<GeneratorConfig> = {},
): SolarSystem {
  let _idCounter = 0;
  const nextId = (): string => `obj_${++_idCounter}`;

  resetNameCounter();

  const cfg = resolveConfig(config);
  const seed = cfg.seed ?? Math.floor(Math.random() * 0xFFFFFFFF);
  const rng = new RNG(seed);
  const star = generateStar(rng, cfg, nextId);
  const archetype = pickArchetype(rng, star.spectralType);
  const profile = cfg.archetypeProfiles[archetype];
  const frostLineAU = star.habitableZoneAU * cfg.frostLineAUFactor;

  // Stage A: draw every RNG value each body needs, in slot order.
  const specs = assembleBodySpecs(rng, star, profile, cfg, frostLineAU);

  // Stage B: build each body from its already-drawn spec.
  const objects: CelestialObject[] = specs.map((spec) => {
    let obj: CelestialObject;
    if (spec.population === "terrestrial") {
      obj = makeTerrestrial(
        rng,
        nextId,
        spec.orbitAU,
        spec.index,
        spec.eccentricity,
        spec.moonCount,
        spec.captureProbability,
        cfg,
        frostLineAU,
        star.mass,
        star.luminosity,
        spec.radius,
        spec.density,
        spec.mass,
        spec.resolvedType,
      );
    } else if (spec.population === "gasGiant") {
      obj = makeGasGiant(
        rng,
        nextId,
        spec.orbitAU,
        spec.index,
        spec.eccentricity,
        spec.moonCount,
        spec.captureProbability,
        cfg,
        frostLineAU,
        star.mass,
        star.luminosity,
        spec.radius,
        spec.density,
        spec.mass,
        spec.resolvedType,
      );
    } else if (spec.population === "iceGiant") {
      obj = makeIceGiant(
        rng,
        nextId,
        spec.orbitAU,
        spec.index,
        spec.eccentricity,
        spec.moonCount,
        spec.captureProbability,
        cfg,
        frostLineAU,
        star.mass,
        star.luminosity,
        spec.radius,
        spec.density,
        spec.mass,
        spec.resolvedType,
      );
    } else if (spec.population === "asteroid") {
      obj = makeAsteroid(
        rng,
        nextId,
        spec.resolvedType as ObjectType.Asteroid | ObjectType.DwarfPlanet,
        spec.orbitAU,
        spec.index,
        spec.eccentricity,
        cfg,
        frostLineAU,
        star.mass,
        star.luminosity,
        spec.radius,
        spec.mass,
      );
    } else {
      obj = makeComet(
        rng,
        nextId,
        spec.orbitAU,
        spec.index,
        spec.eccentricity,
        cfg,
        frostLineAU,
        star.mass,
        star.luminosity,
        spec.radius,
        spec.mass,
      );
    }

    obj.retrograde = spec.retrograde;
    obj.knownAtStart = spec.knownAtStart && obj.type !== ObjectType.Comet;
    return obj;
  });

  objects.sort((a, b) => a.orbitRadius - b.orbitRadius);

  return { seed, star, migrationHistory: archetype, objects };
}

// ── Query helpers ─────────────────────────────────────────────────────────────

export function allObjects(system: SolarSystem): CelestialObject[] {
  return [system.star, ...system.objects.flatMap((obj) => [obj, ...obj.moons])];
}

export function knownObjects(system: SolarSystem): CelestialObject[] {
  return allObjects(system).filter((o) => o.knownAtStart);
}
