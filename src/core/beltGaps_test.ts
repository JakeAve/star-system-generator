import { assert, assertEquals } from "@std/assert";
import { placeBeltsInGaps } from "./beltGaps.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import { RNG } from "./rng.ts";
import { mutualHillRadius } from "./spacing.ts";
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
  const innerOrbitAU = 1.0;
  const giantOrbitAU = 60.0;
  const giantMass = 50;
  const innerMass = 1;

  // Sanity-check the fixture actually produces a giant-adjacent gap under the
  // real DEFAULT_CONFIG threshold — otherwise this test would silently
  // degenerate to only exercising the outer-edge gap (see Task 7 review).
  const mutualHill = mutualHillRadius(
    innerMass,
    giantMass,
    innerOrbitAU,
    giantOrbitAU,
    star.mass,
  );
  const sepInMutualHill = (giantOrbitAU - innerOrbitAU) / mutualHill;
  assert(
    sepInMutualHill > DEFAULT_CONFIG.beltGaps.minGapMutualHill,
    `fixture separation (${sepInMutualHill.toFixed(1)}) must exceed ` +
      `minGapMutualHill (${DEFAULT_CONFIG.beltGaps.minGapMutualHill}) for ` +
      "this to be a genuine giant-adjacent gap",
  );

  const ordered = [
    spec({ orbitAU: innerOrbitAU, mass: innerMass }),
    spec({
      orbitAU: giantOrbitAU,
      mass: giantMass,
      resolvedType: ObjectType.GasGiant,
      population: "gasGiant",
    }),
  ];
  let sawInteriorBelt = false;
  for (let seed = 0; seed < 50; seed++) {
    const belts = placeBeltsInGaps(
      new RNG(seed),
      ordered,
      star,
      DEFAULT_CONFIG,
    );
    for (const belt of belts) {
      assert(
        belt.orbitAU > innerOrbitAU &&
          belt.orbitAU <
            giantOrbitAU + DEFAULT_CONFIG.beltGaps.outerEdge.widthAU,
        `belt at ${belt.orbitAU} AU escaped its gap bounds`,
      );
      assert(belt.population === "asteroid" || belt.population === "comet");
      if (belt.orbitAU > innerOrbitAU && belt.orbitAU < giantOrbitAU) {
        sawInteriorBelt = true;
      }
    }
  }
  assert(
    sawInteriorBelt,
    "the giant-adjacent interior gap never produced a belt across 50 seeds",
  );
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
  // Three-body chain: two genuinely giant-adjacent interior gaps (both above
  // minGapMutualHill) plus the always-present outer-edge gap, so `nearAU`
  // actually has multiple real candidates to choose the nearest among (see
  // Task 7 review — the original fixture only ever produced the outer-edge
  // gap, so this never verified real distance-based selection).
  const innerMass = 1;
  const giantMass = 50;
  const outerMass = 1;
  const innerOrbitAU = 1.0;
  const giantOrbitAU = 30.0;
  const outerOrbitAU = 300.0;

  const gapASep = (giantOrbitAU - innerOrbitAU) /
    mutualHillRadius(
      innerMass,
      giantMass,
      innerOrbitAU,
      giantOrbitAU,
      star.mass,
    );
  const gapBSep = (outerOrbitAU - giantOrbitAU) /
    mutualHillRadius(
      giantMass,
      outerMass,
      giantOrbitAU,
      outerOrbitAU,
      star.mass,
    );
  assert(
    gapASep > DEFAULT_CONFIG.beltGaps.minGapMutualHill,
    `gap A separation (${gapASep.toFixed(1)}) must exceed minGapMutualHill`,
  );
  assert(
    gapBSep > DEFAULT_CONFIG.beltGaps.minGapMutualHill,
    `gap B separation (${gapBSep.toFixed(1)}) must exceed minGapMutualHill`,
  );

  const ordered = [
    spec({ orbitAU: innerOrbitAU, mass: innerMass }),
    spec({
      orbitAU: giantOrbitAU,
      mass: giantMass,
      resolvedType: ObjectType.GasGiant,
      population: "gasGiant",
    }),
    spec({ orbitAU: outerOrbitAU, mass: outerMass }),
  ];
  // Gap A spans (1, 30) — center 15.5. Gap B spans (30, 300) — center 165.
  // Outer edge spans (300, 380) — center 340. nearAU=15 is unambiguously
  // nearest to gap A's center, distance ~0.5 vs ~150 and ~325.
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
      nearAU: 15.0,
      massEarth: 500,
    },
  );
  assert(
    withBoost.length >= withoutBoost.length,
    `boosted belt count (${withBoost.length}) should be >= unboosted (${withoutBoost.length})`,
  );
  const boostedInGapA = withBoost.some((b) =>
    b.orbitAU > innerOrbitAU && b.orbitAU < giantOrbitAU
  );
  assert(
    boostedInGapA,
    "extraBeltMass should force gap A (nearest to nearAU) to fire and produce belts",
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
