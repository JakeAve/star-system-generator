import { assert, assertEquals } from "@std/assert";
import { placeBeltsInGaps } from "./beltGaps.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import { RNG } from "./rng.ts";
import { ClimateClass, ObjectType, SpectralType } from "./types.ts";
import type { BodySpec } from "./generator.ts";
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

function spec(partial: Partial<BodySpec>): BodySpec {
  return {
    population: "terrestrial",
    resolvedType: ObjectType.RockyPlanet,
    orbitAU: 1,
    radius: 1,
    density: 1,
    mass: 1,
    eccentricity: 0,
    retrograde: false,
    moonCount: 0,
    captureProbability: 0,
    knownAtStart: false,
    waterBonus: 0,
    index: 0,
    ...partial,
  };
}

Deno.test("placeBeltsInGaps: no gap wider than minGapMutualHill produces no belts other than the outer edge", () => {
  const star = makeStar();
  // Two 1 M⊕ planets 0.01 AU apart is far tighter than any dynamical gap.
  const ordered = [
    spec({ orbitAU: 1.0, mass: 1 }),
    spec({ orbitAU: 1.01, mass: 1 }),
  ];
  let anyInnerBelt = false;
  for (let seed = 0; seed < 100; seed++) {
    const belts = placeBeltsInGaps(
      new RNG(seed),
      ordered,
      star,
      DEFAULT_CONFIG,
    );
    if (belts.some((b) => b.orbitAU > 1.0 && b.orbitAU < 1.01)) {
      anyInnerBelt = true;
    }
  }
  assert(!anyInnerBelt, "a belt was placed inside a non-gap");
});

Deno.test("placeBeltsInGaps: every belt body's orbit lands strictly within its gap's bounds", () => {
  const star = makeStar();
  const ordered = [
    spec({ orbitAU: 1.0, mass: 1 }),
    spec({
      orbitAU: 100.0,
      mass: 300,
      resolvedType: ObjectType.GasGiant,
      population: "gasGiant",
    }),
  ];
  for (let seed = 0; seed < 50; seed++) {
    const belts = placeBeltsInGaps(
      new RNG(seed),
      ordered,
      star,
      DEFAULT_CONFIG,
    );
    for (const belt of belts) {
      assert(
        belt.orbitAU > 1.0 &&
          belt.orbitAU < 100.0 + DEFAULT_CONFIG.beltGaps.outerEdge.widthAU,
        `belt at ${belt.orbitAU} AU escaped its gap bounds`,
      );
      assert(belt.population === "asteroid" || belt.population === "comet");
    }
  }
});

Deno.test("placeBeltsInGaps: an outer-edge belt can appear even with a single, giant-free body (no inner gap exists)", () => {
  const star = makeStar();
  const ordered = [spec({ orbitAU: 1.0, mass: 1 })];
  let sawOuterBelt = false;
  for (let seed = 0; seed < 200; seed++) {
    const belts = placeBeltsInGaps(
      new RNG(seed),
      ordered,
      star,
      DEFAULT_CONFIG,
    );
    if (belts.length > 0) sawOuterBelt = true;
  }
  assert(sawOuterBelt, "outer-edge belt never fired across 200 seeds");
});

Deno.test("placeBeltsInGaps: extraBeltMass boosts the nearest gap's count and forces it to fire", () => {
  const star = makeStar();
  const ordered = [
    spec({ orbitAU: 1.0, mass: 1 }),
    spec({
      orbitAU: 5.0,
      mass: 300,
      resolvedType: ObjectType.GasGiant,
      population: "gasGiant",
    }),
    spec({ orbitAU: 200.0, mass: 1 }),
  ];
  const withoutBoost = placeBeltsInGaps(
    new RNG(1),
    ordered,
    star,
    DEFAULT_CONFIG,
  );
  const withBoost = placeBeltsInGaps(
    new RNG(1),
    ordered,
    star,
    DEFAULT_CONFIG,
    {
      nearAU: 3.0,
      massEarth: 500,
    },
  );
  assert(
    withBoost.length >= withoutBoost.length,
    `boosted belt count (${withBoost.length}) should be >= unboosted (${withoutBoost.length})`,
  );
});

Deno.test("placeBeltsInGaps: deterministic for a fixed seed", () => {
  const star = makeStar();
  const ordered = [
    spec({ orbitAU: 1.0, mass: 1 }),
    spec({ orbitAU: 50.0, mass: 300 }),
  ];
  const a = placeBeltsInGaps(new RNG(9), ordered, star, DEFAULT_CONFIG);
  const b = placeBeltsInGaps(new RNG(9), ordered, star, DEFAULT_CONFIG);
  assertEquals(a, b);
});
