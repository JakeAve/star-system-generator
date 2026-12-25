// system-seeder-2/generator.ts

import {
  type CelestialObject,
  ClimateClass,
  type DeepPartial,
  type EccentricitySpec,
  type GeneratorConfig,
  type GiantEventType,
  ObjectType,
  Resource,
  type ResourceDeposit,
  type ResourceWeights,
  type SolarSystem,
  type Star,
} from "./types.ts";
import {
  classifyStructural,
  climateClassFor,
  equilibriumTempK,
} from "./classify.ts";
import { generateName, resetNameCounter, RNG } from "./rng.ts";
import { resolveConfig } from "./config-merge.ts";
import {
  nextSpacedOrbit,
  resolveOverlaps,
  routeAroundReservedOrbits,
} from "./spacing.ts";
import {
  buildRadiusChain,
  drawMassArchitectureParams,
} from "./massArchitecture.ts";
import { pickGiantEvent } from "./giantEvents.ts";
import { reserveGiantOrbits } from "./giantReservation.ts";
import { applyMigrationSweep } from "./giantSweep.ts";
import { placeBeltsInGaps } from "./beltGaps.ts";
import { assignMoonSystem, R_EARTH_IN_AU } from "./moons.ts";
import type { MoonSpec, RingSpec } from "./types.ts";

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
  parentRadius: number,
  starMass: number,
  config: GeneratorConfig,
  frostLineAU: number,
  spec: MoonSpec,
  starLuminosity: number,
): CelestialObject {
  // Hill sphere radius in AU — converts hill-fraction orbits (irregulars).
  const hillSphereAU = parentOrbitAU *
    Math.cbrt((parentMass * M_EARTH_IN_SOLAR) / (3 * starMass));
  const moonOrbitAU = spec.orbitPlanetRadii !== undefined
    ? spec.orbitPlanetRadii * parentRadius * R_EARTH_IN_AU
    : spec.orbitHillFraction! * hillSphereAU;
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
    eccentricity: spec.eccentricity,
    radius: spec.radius,
    mass: spec.mass,
    settlementCap: settlementCap(
      ObjectType.Moon,
      spec.radius,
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
    moonRegime: spec.regime,
    // Only emit the key when true; an explicit `undefined` value would be
    // dropped by JSON.stringify, breaking round-trip equality (the in-memory
    // object would carry the key while the parsed copy would not).
    ...(spec.regime === "irregular" ? { capturedMoon: true } : {}),
    orbitalPhase: r2(rng.float(0, 1)),
    periapsisAngle: r3(rng.float(0, Math.PI * 2)),
    retrograde: spec.retrograde,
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
  /** Filled by assignMoonSystem after final orbits are known; [] until then. */
  moonSpecs: MoonSpec[];
  /** Ring system (giants only), also assigned post-orbit. */
  rings?: RingSpec;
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
      moonSpecs: [],
      knownAtStart: false,
      waterBonus: 0,
      index: i,
    });
    prevMass = comp.mass;
  }
  return specs;
}

/**
 * Applies a GiantEventDefinition.baseSequenceOverrides (or, for "none", no
 * override at all — see the caller) uniformly across an already-assembled
 * base sequence: moon count, water bonus, and a knownCount countdown.
 */
function applyBaseSequenceOverrides(
  baseSpecs: BodySpec[],
  overrides: {
    waterBonus?: number;
    knownCount?: number;
  },
): BodySpec[] {
  const waterBonus = overrides.waterBonus ?? 0;
  let knownRemaining = overrides.knownCount ?? 0;
  return baseSpecs.map((spec) => {
    const isKnown = knownRemaining > 0;
    if (isKnown) knownRemaining--;
    return {
      ...spec,
      waterBonus,
      knownAtStart: isKnown,
    };
  });
}

/** Reassigns each population's naming index 0..k-1 in final array order. */
function reindexByPopulation(specs: BodySpec[]): BodySpec[] {
  const counters: Record<BodySpec["population"], number> = {
    terrestrial: 0,
    gasGiant: 0,
    iceGiant: 0,
    asteroid: 0,
    comet: 0,
  };
  return specs.map((spec) => ({
    ...spec,
    index: counters[spec.population]++,
  }));
}

/**
 * Stage A (design doc's Order of Operations, steps 1-5): rolls the single
 * giant event for this system, then — depending on category — either
 * reserves giant orbits before the base sequence runs ("stayedPut") or
 * assembles the base sequence first and sweeps it afterward ("migrated"),
 * then places belts in whatever dynamical gaps the result has. "none"
 * skips both mechanisms: the base sequence is untouched, only belts
 * (outer-edge only, since there's no giant) may be added on top.
 */
export function assembleBodySpecs(
  rng: RNG,
  star: Star,
  cfg: GeneratorConfig,
  frostLineAU: number,
): { specs: BodySpec[]; giantEvent: GiantEventType } {
  const giantEvent = pickGiantEvent(rng, star.spectralType, cfg);

  if (giantEvent === "none") {
    const baseSpecs = assembleBaseSequence(rng, star, cfg);
    const belts = placeBeltsInGaps(rng, baseSpecs, star, cfg);
    return {
      specs: reindexByPopulation([...baseSpecs, ...belts]),
      giantEvent,
    };
  }

  const event = cfg.giantEvents[giantEvent];

  if (event.category === "stayedPut") {
    const giantSpecs = reserveGiantOrbits(rng, event, star, cfg);
    const reserved = giantSpecs.map((g) => ({
      orbitAU: g.orbitAU,
      mass: g.mass,
    }));
    const baseSpecs = assembleBaseSequence(rng, star, cfg, reserved);
    const overriddenBase = applyBaseSequenceOverrides(
      baseSpecs,
      event.baseSequenceOverrides ?? {},
    );
    const combined = [...overriddenBase, ...giantSpecs].sort(
      (a, b) => a.orbitAU - b.orbitAU,
    );
    const repairedOrbits = resolveOverlaps(
      rng,
      combined,
      star.mass,
      cfg.dynamicalSpacing,
    );
    const repaired = combined.map((s, i) => ({
      ...s,
      orbitAU: repairedOrbits[i],
    }));
    const belts = placeBeltsInGaps(rng, repaired, star, cfg);
    return {
      specs: reindexByPopulation([...repaired, ...belts]),
      giantEvent,
    };
  }

  // migrated
  const baseSpecs = assembleBaseSequence(rng, star, cfg);
  const sweep = applyMigrationSweep(
    rng,
    event,
    baseSpecs,
    star,
    cfg,
    frostLineAU,
  );
  const overriddenSurvivors = applyBaseSequenceOverrides(
    sweep.specs,
    event.baseSequenceOverrides ?? {},
  );
  const combined = [...overriddenSurvivors, ...sweep.giantSpecs].sort(
    (a, b) => a.orbitAU - b.orbitAU,
  );
  const repairedOrbits = resolveOverlaps(
    rng,
    combined,
    star.mass,
    cfg.dynamicalSpacing,
  );
  const repaired = combined.map((s, i) => ({
    ...s,
    orbitAU: repairedOrbits[i],
  }));
  const extraBeltMass = event.sweepEffect === "convertToBelt"
    ? { nearAU: sweep.sweptMidAU, massEarth: sweep.sweptMassEarth }
    : undefined;
  const belts = placeBeltsInGaps(rng, repaired, star, cfg, extraBeltMass);
  return {
    specs: reindexByPopulation([...repaired, ...belts]),
    giantEvent,
  };
}

export function makeTerrestrial(
  rng: RNG,
  nextId: () => string,
  orbitAU: number,
  index: number,
  eccentricity: number,
  moonSpecs: MoonSpec[],
  config: GeneratorConfig,
  frostLineAU: number,
  starMass: number,
  luminosity: number,
  radius: number,
  // deno-lint-ignore no-unused-vars
  density: number,
  mass: number,
  type: ObjectType,
  waterBonus: number = 0,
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
    orbitRadius: rsig(orbitAU, 6),
    orbitPeriod,
    eccentricity,
    radius,
    mass,
    equilibriumTempK: rsig(tempK),
    climateClass: climateClassFor(tempK, config.climate),
    settlementCap: settlementCap(type, radius, config, 0, frostLineAU),
    deposits: generateDeposits(
      rng,
      type,
      config,
      orbitAU,
      frostLineAU,
      waterBonus,
    ),
    moons: moonSpecs.map((ms, i) =>
      makeMoon(
        rng,
        nextId,
        i,
        id,
        orbitAU,
        mass,
        radius,
        starMass,
        config,
        frostLineAU,
        ms,
        luminosity,
      )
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
  moonSpecs: MoonSpec[],
  config: GeneratorConfig,
  frostLineAU: number,
  starMass: number,
  starLuminosity: number,
  radius: number,
  // deno-lint-ignore no-unused-vars
  density: number,
  mass: number,
  type: ObjectType,
  rings: RingSpec | undefined,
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
    orbitRadius: rsig(orbitAU, 6),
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
    moons: moonSpecs.map((ms, i) =>
      makeMoon(
        rng,
        nextId,
        i,
        id,
        orbitAU,
        mass,
        radius,
        starMass,
        config,
        frostLineAU,
        ms,
        starLuminosity,
      )
    ),
    knownAtStart: false,
    orbitalPhase: r2(rng.float(0, 1)),
    periapsisAngle: r3(rng.float(0, Math.PI * 2)),
    retrograde: false,
    rotationPeriodDays,
    tidallyLocked,
    ...(rings ? { rings } : {}),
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
  moonSpecs: MoonSpec[],
  config: GeneratorConfig,
  frostLineAU: number,
  starMass: number,
  starLuminosity: number,
  radius: number,
  // deno-lint-ignore no-unused-vars
  density: number,
  mass: number,
  type: ObjectType,
  rings: RingSpec | undefined,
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
    orbitRadius: rsig(orbitAU, 6),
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
    moons: moonSpecs.map((ms, i) =>
      makeMoon(
        rng,
        nextId,
        i,
        id,
        orbitAU,
        mass,
        radius,
        starMass,
        config,
        frostLineAU,
        ms,
        starLuminosity,
      )
    ),
    knownAtStart: false,
    orbitalPhase: r2(rng.float(0, 1)),
    periapsisAngle: r3(rng.float(0, Math.PI * 2)),
    retrograde: false,
    rotationPeriodDays,
    tidallyLocked,
    ...(rings ? { rings } : {}),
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
  moonSpecs: MoonSpec[],
): CelestialObject {
  const rotRange = type === ObjectType.DwarfPlanet
    ? config.rotationPeriodDays.dwarfPlanet
    : config.rotationPeriodDays.asteroid;
  const id = nextId();

  return {
    id,
    name: generateName(rng, type, index),
    type,
    orbitRadius: rsig(orbitAU, 6),
    orbitPeriod: Math.max(
      1,
      Math.round(Math.sqrt(orbitAU ** 3 / starMass) * 365),
    ),
    eccentricity,
    radius,
    mass,
    settlementCap: settlementCap(type, radius, config, 0, frostLineAU),
    deposits: generateDeposits(rng, type, config, orbitAU, frostLineAU),
    moons: moonSpecs.map((ms, i) =>
      makeMoon(
        rng,
        nextId,
        i,
        id,
        orbitAU,
        mass,
        radius,
        starMass,
        config,
        frostLineAU,
        ms,
        starLuminosity,
      )
    ),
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
    orbitRadius: rsig(orbitAU, 6),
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
  const frostLineAU = star.habitableZoneAU * cfg.frostLineAUFactor;

  // Stage A: roll the giant event and draw every RNG value each body needs.
  const { specs: rawSpecs, giantEvent } = assembleBodySpecs(
    rng,
    star,
    cfg,
    frostLineAU,
  );
  // Final safety net: drop any major body that still exceeds
  // maxSystemOrbitAU despite every per-step/per-pass bound upstream (see
  // the config field's doc comment for the compounding scenario this
  // catches). Belts are unaffected — they're excluded from this filter and
  // anchor to whatever major bodies survive it.
  const MAJOR_POPULATIONS = new Set<BodySpec["population"]>([
    "terrestrial",
    "gasGiant",
    "iceGiant",
  ]);
  const gated = rawSpecs.filter(
    (s) =>
      !MAJOR_POPULATIONS.has(s.population) ||
      s.orbitAU <= cfg.maxSystemOrbitAU,
  );

  // Stage A, final step: moons & rings. Runs strictly AFTER orbit layout
  // (routing/repair/650 AU filter) because the Hill sphere and tidal gate
  // depend on each body's FINAL orbit. All RNG stays in Stage A.
  const specs = gated.map((s) => {
    const assigned = assignMoonSystem(rng, s, star.mass, frostLineAU, cfg);
    return { ...s, moonSpecs: assigned.moonSpecs, rings: assigned.rings };
  });

  // Stage B: build each body from its already-drawn spec. (unchanged)
  const objects: CelestialObject[] = specs.map((spec) => {
    let obj: CelestialObject;
    if (spec.population === "terrestrial") {
      obj = makeTerrestrial(
        rng,
        nextId,
        spec.orbitAU,
        spec.index,
        spec.eccentricity,
        spec.moonSpecs,
        cfg,
        frostLineAU,
        star.mass,
        star.luminosity,
        spec.radius,
        spec.density,
        spec.mass,
        spec.resolvedType,
        spec.waterBonus,
      );
    } else if (spec.population === "gasGiant") {
      obj = makeGasGiant(
        rng,
        nextId,
        spec.orbitAU,
        spec.index,
        spec.eccentricity,
        spec.moonSpecs,
        cfg,
        frostLineAU,
        star.mass,
        star.luminosity,
        spec.radius,
        spec.density,
        spec.mass,
        spec.resolvedType,
        spec.rings,
      );
    } else if (spec.population === "iceGiant") {
      obj = makeIceGiant(
        rng,
        nextId,
        spec.orbitAU,
        spec.index,
        spec.eccentricity,
        spec.moonSpecs,
        cfg,
        frostLineAU,
        star.mass,
        star.luminosity,
        spec.radius,
        spec.density,
        spec.mass,
        spec.resolvedType,
        spec.rings,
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
        spec.moonSpecs,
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

  return { seed, star, giantEvent, objects };
}

// ── Query helpers ─────────────────────────────────────────────────────────────

export function allObjects(system: SolarSystem): CelestialObject[] {
  return [system.star, ...system.objects.flatMap((obj) => [obj, ...obj.moons])];
}

/** The star, planet, moon or minor body with that id, or `undefined`. */
export function findObject(
  system: SolarSystem,
  id: string,
): CelestialObject | undefined {
  return allObjects(system).find((o) => o.id === id);
}

export function knownObjects(system: SolarSystem): CelestialObject[] {
  return allObjects(system).filter((o) => o.knownAtStart);
}
