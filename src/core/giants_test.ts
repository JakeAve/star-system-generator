import { assert, assertEquals } from "@std/assert";
import { placeGiantCluster } from "./giants.ts";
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

Deno.test("placeGiantCluster: giantCount many giants are strictly increasing in orbitAU", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.dynamicallyCold;
  const specs = placeGiantCluster(new RNG(1), event, star, DEFAULT_CONFIG, 5.0);
  assert(
    specs.length >= event.giantCount.min &&
      specs.length <= event.giantCount.max,
  );
  for (let i = 1; i < specs.length; i++) {
    assert(
      specs[i].orbitAU > specs[i - 1].orbitAU,
      `giant ${i} not spaced outward`,
    );
  }
});

Deno.test("placeGiantCluster: first giant's orbit equals firstOrbitAU", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.warmJupiter;
  const specs = placeGiantCluster(new RNG(2), event, star, DEFAULT_CONFIG, 0.6);
  assertEquals(specs[0].orbitAU, 0.6);
});

Deno.test("placeGiantCluster: every spec resolves to GasGiant or IceGiant", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.dynamicallyCold;
  for (let seed = 0; seed < 30; seed++) {
    const specs = placeGiantCluster(
      new RNG(seed),
      event,
      star,
      DEFAULT_CONFIG,
      5.0,
    );
    for (const spec of specs) {
      assert(
        spec.resolvedType === ObjectType.GasGiant ||
          spec.resolvedType === ObjectType.IceGiant,
        `unexpected resolvedType ${spec.resolvedType}`,
      );
      assert(spec.population === "gasGiant" || spec.population === "iceGiant");
    }
  }
});

Deno.test("placeGiantCluster: knownCount giants (in cluster order) are knownAtStart", () => {
  const star = makeStar();
  const event = {
    ...DEFAULT_CONFIG.giantEvents.dynamicallyCold,
    giantCount: { min: 3, max: 3 },
    knownCount: 2,
  };
  const specs = placeGiantCluster(new RNG(3), event, star, DEFAULT_CONFIG, 5.0);
  assertEquals(specs.map((s: BodySpec) => s.knownAtStart), [true, true, false]);
});

Deno.test("placeGiantCluster: deterministic for a fixed seed", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.grandTack;
  const a = placeGiantCluster(new RNG(9), event, star, DEFAULT_CONFIG, 4.0);
  const b = placeGiantCluster(new RNG(9), event, star, DEFAULT_CONFIG, 4.0);
  assertEquals(a, b);
});

Deno.test("placeGiantCluster: stops chaining giants past maxGiantOrbitAU", () => {
  const star = makeStar(); // 1 M☉, HZ 1 AU
  const event = {
    ...DEFAULT_CONFIG.giantEvents.dynamicallyCold,
    giantCount: { min: 4, max: 4 },
    giantTypeMix: { gasGiant: 1, iceGiant: 0 },
  };
  for (let seed = 0; seed < 50; seed++) {
    const specs = placeGiantCluster(
      new RNG(seed),
      event,
      star,
      DEFAULT_CONFIG,
      200, // first giant close to the ceiling: chain must stop early
    );
    assert(specs.length >= 1, "the first giant is always placed");
    assert(
      specs.length < 4,
      `chain should hit the 250 AU ceiling before 4 giants, placed ${specs.length}`,
    );
    for (const s of specs) {
      assert(
        s.orbitAU <= DEFAULT_CONFIG.maxGiantOrbitAU,
        `giant at ${s.orbitAU} AU exceeds maxGiantOrbitAU`,
      );
    }
  }
});

Deno.test("placeGiantCluster: chains starting deep inside the ceiling still place every giant", () => {
  const star = makeStar();
  const event = {
    ...DEFAULT_CONFIG.giantEvents.dynamicallyCold,
    giantCount: { min: 4, max: 4 },
    giantTypeMix: { gasGiant: 1, iceGiant: 0 },
  };
  // 5 AU start, ratio ≤ ~3.1 per step → worst case ~150 AU, under 250.
  const specs = placeGiantCluster(new RNG(7), event, star, DEFAULT_CONFIG, 5);
  assertEquals(specs.length, 4);
});
