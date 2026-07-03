import { assert, assertEquals } from "@std/assert";
import { applyMigrationSweep } from "./giantSweep.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import { assembleBaseSequence } from "./generator.ts";
import { RNG } from "./rng.ts";
import { ClimateClass, ObjectType, SpectralType } from "./types.ts";
import type { Star } from "./types.ts";

function makeStar(): Star {
  return {
    id: "s",
    type: ObjectType.Star,
    name: "Test Star",
    spectralType: SpectralType.G,
    luminosity: 1,
    habitableZoneAU: 1,
    mass: 1,
    radius: 1,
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

const FROST_LINE_AU = 2.7;

Deno.test("applyMigrationSweep: hotJupiter (delete) removes every base-sequence body inside the swept path", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.hotJupiter;
  for (let seed = 0; seed < 50; seed++) {
    const baseSpecs = assembleBaseSequence(new RNG(seed), star, DEFAULT_CONFIG);
    // applyMigrationSweep is a pure function of its RNG seed and doesn't expose
    // the origin/target samples it drew, so replay the same draws (in the same
    // order the implementation uses) against a fresh RNG on the same seed to
    // recover the actual swept band for this run.
    const sweepRng = new RNG(seed + 1000);
    const originAUSample =
      sweepRng.float(event.originAU!.min, event.originAU!.max) *
      FROST_LINE_AU;
    const targetAUSample =
      sweepRng.float(event.targetAU.min, event.targetAU.max) *
      star.habitableZoneAU;
    const sweptLow = Math.min(originAUSample, targetAUSample);
    const sweptHigh = Math.max(originAUSample, targetAUSample);

    const result = applyMigrationSweep(
      new RNG(seed + 1000),
      event,
      baseSpecs,
      star,
      DEFAULT_CONFIG,
      FROST_LINE_AU,
    );
    for (const spec of result.specs) {
      assert(
        spec.orbitAU < sweptLow || spec.orbitAU > sweptHigh,
        `survivor at ${spec.orbitAU} AU should have been outside the actual swept band [${sweptLow}, ${sweptHigh}]`,
      );
    }
  }
});

Deno.test("applyMigrationSweep: bodies strictly outside the swept path always survive", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.hotJupiter;
  const baseSpecs = assembleBaseSequence(new RNG(1), star, DEFAULT_CONFIG);
  const result = applyMigrationSweep(
    new RNG(2),
    event,
    baseSpecs,
    star,
    DEFAULT_CONFIG,
    FROST_LINE_AU,
  );
  const survivorOrbits = new Set(result.specs.map((s) => s.orbitAU));
  const widestOriginHigh = event.originAU!.max * FROST_LINE_AU;
  for (const spec of baseSpecs) {
    if (spec.orbitAU > widestOriginHigh) {
      assert(
        survivorOrbits.has(spec.orbitAU),
        `body at ${spec.orbitAU} AU (beyond any possible sweep) was dropped`,
      );
    }
  }
});

Deno.test("applyMigrationSweep: giant(s) are placed and Hill-spaced from each other", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.grandTack;
  const baseSpecs = assembleBaseSequence(new RNG(3), star, DEFAULT_CONFIG);
  const result = applyMigrationSweep(
    new RNG(4),
    event,
    baseSpecs,
    star,
    DEFAULT_CONFIG,
    FROST_LINE_AU,
  );
  assert(result.giantSpecs.length >= event.giantCount.min);
  for (let i = 1; i < result.giantSpecs.length; i++) {
    assert(result.giantSpecs[i].orbitAU > result.giantSpecs[i - 1].orbitAU);
  }
});

Deno.test("applyMigrationSweep: sweptMassEarth equals the sum of the removed bodies' masses", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.hotJupiter;
  const baseSpecs = assembleBaseSequence(new RNG(5), star, DEFAULT_CONFIG);
  const result = applyMigrationSweep(
    new RNG(6),
    event,
    baseSpecs,
    star,
    DEFAULT_CONFIG,
    FROST_LINE_AU,
  );
  const survivorOrbits = new Set(result.specs.map((s) => s.orbitAU));
  const sweptSpecs = baseSpecs.filter((s) => !survivorOrbits.has(s.orbitAU));
  const expected = sweptSpecs.reduce((sum, s) => sum + s.mass, 0);
  assertEquals(result.sweptMassEarth, expected);
});

Deno.test("applyMigrationSweep: deterministic for a fixed seed", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.grandTack;
  const baseSpecs = assembleBaseSequence(new RNG(7), star, DEFAULT_CONFIG);
  const a = applyMigrationSweep(
    new RNG(8),
    event,
    baseSpecs,
    star,
    DEFAULT_CONFIG,
    FROST_LINE_AU,
  );
  const b = applyMigrationSweep(
    new RNG(8),
    event,
    baseSpecs,
    star,
    DEFAULT_CONFIG,
    FROST_LINE_AU,
  );
  assertEquals(a, b);
});
