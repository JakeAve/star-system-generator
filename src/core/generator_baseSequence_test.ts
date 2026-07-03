import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { assembleBaseSequence, massFromRadiusDensity } from "./generator.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import { RNG } from "./rng.ts";
import { ClimateClass, ObjectType, SpectralType } from "./types.ts";
import type { Star } from "./types.ts";

function makeStar(spectralType: SpectralType): Star {
  return {
    id: "s",
    type: ObjectType.Star,
    name: "Test Star",
    spectralType,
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

Deno.test("assembleBaseSequence: orbits strictly increase and start at/above the drawn inner edge", () => {
  const star = makeStar(SpectralType.G);
  const specs = assembleBaseSequence(new RNG(1), star, DEFAULT_CONFIG);
  for (let i = 1; i < specs.length; i++) {
    assert(
      specs[i].orbitAU > specs[i - 1].orbitAU,
      `orbit ${i} (${specs[i].orbitAU}) not > orbit ${i - 1} (${
        specs[i - 1].orbitAU
      })`,
    );
  }
  if (specs.length > 0) {
    assert(specs[0].orbitAU > 0, "first orbit should be positive");
  }
});

Deno.test("assembleBaseSequence: every spec has mass = density * radius^3 and population terrestrial", () => {
  const star = makeStar(SpectralType.M);
  const specs = assembleBaseSequence(new RNG(2), star, DEFAULT_CONFIG);
  assert(
    specs.length > 0,
    "M dwarf should get at least one base-sequence planet in most seeds",
  );
  for (const spec of specs) {
    assertEquals(spec.population, "terrestrial");
    assertAlmostEquals(
      spec.mass,
      massFromRadiusDensity(spec.radius, spec.density),
      1e-9,
    );
    assert(
      spec.radius >=
          DEFAULT_CONFIG.baseSequence.massArchitecture.radiusClamp.min &&
        spec.radius <=
          DEFAULT_CONFIG.baseSequence.massArchitecture.radiusClamp.max,
      `radius ${spec.radius} outside the configured clamp`,
    );
  }
});

Deno.test("assembleBaseSequence: index runs 0..n-1 in order", () => {
  const star = makeStar(SpectralType.K);
  const specs = assembleBaseSequence(new RNG(3), star, DEFAULT_CONFIG);
  specs.forEach((spec, i) => assertEquals(spec.index, i));
});

Deno.test("assembleBaseSequence: deterministic for a fixed seed", () => {
  const star = makeStar(SpectralType.G);
  const a = assembleBaseSequence(new RNG(9), star, DEFAULT_CONFIG);
  const b = assembleBaseSequence(new RNG(9), star, DEFAULT_CONFIG);
  assertEquals(a, b);
});

Deno.test("assembleBaseSequence: planet count respects the star's configured range", () => {
  for (let seed = 0; seed < 30; seed++) {
    const star = makeStar(SpectralType.O);
    const specs = assembleBaseSequence(new RNG(seed), star, DEFAULT_CONFIG);
    const range =
      DEFAULT_CONFIG.baseSequence.countRangeBySpectralType[SpectralType.O];
    assert(
      specs.length >= range.min && specs.length <= range.max,
      `O-type count ${specs.length} outside [${range.min}, ${range.max}]`,
    );
  }
});

Deno.test("assembleBaseSequence: with a reserved giant, no planet lands inside its Hill sphere", () => {
  const star = makeStar(SpectralType.G);
  const reserved = [{ orbitAU: 1.0, mass: 300 }];
  for (let seed = 0; seed < 30; seed++) {
    const specs = assembleBaseSequence(
      new RNG(seed),
      star,
      DEFAULT_CONFIG,
      reserved,
    );
    for (const spec of specs) {
      // Re-derive using the same primitive assembleBaseSequence itself uses.
      const sep = Math.abs(spec.orbitAU - reserved[0].orbitAU);
      const hill = Math.cbrt(
        ((spec.mass + reserved[0].mass) * 3.003e-6) / (3 * star.mass),
      ) * ((spec.orbitAU + reserved[0].orbitAU) / 2);
      const sepInMutualHill = sep / hill;
      assert(
        sepInMutualHill >=
          DEFAULT_CONFIG.dynamicalSpacing.floorMutualHill - 1e-6,
        `seed ${seed}: planet at ${spec.orbitAU} AU is inside the reserved giant's Hill sphere (sep=${sepInMutualHill})`,
      );
    }
  }
});

Deno.test("assembleBaseSequence: with no reservedOrbits argument, behaves exactly as before (backward compatible)", () => {
  const star = makeStar(SpectralType.K);
  const a = assembleBaseSequence(new RNG(15), star, DEFAULT_CONFIG);
  const b = assembleBaseSequence(new RNG(15), star, DEFAULT_CONFIG, []);
  assertEquals(a, b);
});
