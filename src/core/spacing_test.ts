import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { M_EARTH_IN_SOLAR } from "./generator.ts";
import {
  drawDynamicalSpacing,
  hillMassFactor,
  mutualHillRadius,
  nextSpacedOrbit,
  resolveOverlaps,
  routeAroundReservedOrbits,
  spaceOrbits,
  standardNormal,
} from "./spacing.ts";
import { RNG } from "./rng.ts";

Deno.test("mutualHillRadius: matches the hand-computed formula", () => {
  // two 1 M⊕ planets at 1.0 and 1.1 AU around a 1 M☉ star
  const mi = 1, mo = 1, ai = 1.0, ao = 1.1, star = 1;
  const expected = Math.cbrt(((mi + mo) * M_EARTH_IN_SOLAR) / (3 * star)) *
    ((ai + ao) / 2);
  assertAlmostEquals(mutualHillRadius(mi, mo, ai, ao, star), expected, 1e-12);
});

Deno.test("mutualHillRadius: grows with mass and with distance", () => {
  const light = mutualHillRadius(1, 1, 1.0, 1.1, 1);
  const heavy = mutualHillRadius(100, 100, 1.0, 1.1, 1);
  const far = mutualHillRadius(1, 1, 5.0, 5.1, 1);
  assert(heavy > light, "more massive pair → larger Hill radius");
  assert(far > light, "wider orbit → larger Hill radius");
});

Deno.test("mutualHillRadius: shrinks with heavier star", () => {
  const sunlike = mutualHillRadius(1, 1, 1.0, 1.1, 1);
  const massive = mutualHillRadius(1, 1, 1.0, 1.1, 2);
  assert(massive < sunlike, "heavier star → smaller Hill radius");
});

const SPACING_CFG = {
  floorMutualHill: 10,
  meanMutualHill: 21.7,
  sigmaMutualHill: 9.5,
};

Deno.test("standardNormal: ~zero mean, ~unit variance over many draws", () => {
  const rng = new RNG(42);
  const n = 20000;
  let sum = 0, sumsq = 0;
  for (let i = 0; i < n; i++) {
    const z = standardNormal(rng);
    sum += z;
    sumsq += z * z;
  }
  const mean = sum / n;
  const variance = sumsq / n - mean * mean;
  assertAlmostEquals(mean, 0, 0.05);
  assertAlmostEquals(variance, 1, 0.1);
});

Deno.test("drawDynamicalSpacing: never returns below the floor", () => {
  const rng = new RNG(7);
  for (let i = 0; i < 5000; i++) {
    assert(
      drawDynamicalSpacing(rng, SPACING_CFG) >= SPACING_CFG.floorMutualHill,
    );
  }
});

Deno.test("drawDynamicalSpacing: sample mean is near the target", () => {
  const rng = new RNG(123);
  const n = 50000;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += drawDynamicalSpacing(rng, SPACING_CFG);
  const mean = sum / n;
  // floor clamping nudges the mean up slightly; allow a generous band.
  assert(mean > 20 && mean < 24, `mean ${mean} out of expected band`);
});

Deno.test("drawDynamicalSpacing: deterministic for a fixed seed", () => {
  const a = new RNG(99);
  const b = new RNG(99);
  assertEquals(
    drawDynamicalSpacing(a, SPACING_CFG),
    drawDynamicalSpacing(b, SPACING_CFG),
  );
});

Deno.test("spaceOrbits: returns one orbit per mass, anchored at the inner edge", () => {
  const rng = new RNG(1);
  const orbits = spaceOrbits(rng, [1, 1, 1, 1], 0.1, 1, SPACING_CFG);
  assertEquals(orbits.length, 4);
  assertEquals(orbits[0], 0.1);
});

Deno.test("spaceOrbits: orbits are strictly increasing", () => {
  const rng = new RNG(2);
  const orbits = spaceOrbits(rng, [2, 1, 3, 1, 2, 4], 0.05, 0.8, SPACING_CFG);
  for (let i = 1; i < orbits.length; i++) {
    assert(orbits[i] > orbits[i - 1], `orbit ${i} not greater than ${i - 1}`);
  }
});

Deno.test("spaceOrbits: every adjacent pair is at least the floor apart", () => {
  const rng = new RNG(3);
  const masses = [1, 1.2, 0.8, 1.5, 1];
  const orbits = spaceOrbits(rng, masses, 0.1, 1, SPACING_CFG);
  for (let i = 1; i < orbits.length; i++) {
    const rh = mutualHillRadius(
      masses[i - 1],
      masses[i],
      orbits[i - 1],
      orbits[i],
      1,
    );
    const delta = (orbits[i] - orbits[i - 1]) / rh;
    assert(
      delta >= SPACING_CFG.floorMutualHill - 1e-6,
      `pair ${i} spacing ${delta} below floor`,
    );
  }
});

Deno.test("spaceOrbits: a giant opens a much wider gap than a small planet", () => {
  // Same seed → same Δ draws; only the masses differ.
  const small = spaceOrbits(new RNG(5), [1, 1], 1.0, 1, SPACING_CFG);
  const giant = spaceOrbits(new RNG(5), [1, 318], 1.0, 1, SPACING_CFG);
  const smallGap = small[1] - small[0];
  const giantGap = giant[1] - giant[0];
  assert(
    giantGap > 3 * smallGap,
    "Jupiter-mass neighbour should push the next orbit far out",
  );
});

Deno.test("spaceOrbits: handles a single body and an empty list", () => {
  assertEquals(spaceOrbits(new RNG(1), [1], 0.3, 1, SPACING_CFG), [0.3]);
  assertEquals(spaceOrbits(new RNG(1), [], 0.3, 1, SPACING_CFG), []);
});

Deno.test("hillMassFactor: matches the cube-root term inside mutualHillRadius", () => {
  const cases: Array<[number, number, number, number, number]> = [
    [1, 1, 1.0, 1.1, 1],
    [100, 200, 2.0, 3.0, 0.5],
    [5000, 5000, 0.1, 0.2, 0.1],
  ];
  for (const [mi, mo, ai, ao, star] of cases) {
    const factor = hillMassFactor(mi, mo, star);
    const expected = mutualHillRadius(mi, mo, ai, ao, star) / ((ai + ao) / 2);
    assertAlmostEquals(factor, expected, 1e-12);
  }
});

Deno.test("spaceOrbits: heavy-mass regime triggers the k-clamp (known limitation)", () => {
  // Masses/star chosen so delta*c/2 comfortably exceeds 1, forcing k=0.9.
  const rng = new RNG(11);
  const masses = [5000, 5000, 5000];
  const innerEdgeAU = 0.1;
  const starMassSolar = 0.1;
  const orbits = spaceOrbits(
    rng,
    masses,
    innerEdgeAU,
    starMassSolar,
    SPACING_CFG,
  );

  // Properties that DO still hold even when the clamp engages.
  assertEquals(orbits.length, masses.length);
  for (const a of orbits) {
    assert(Number.isFinite(a), `orbit ${a} is not finite`);
  }
  for (let i = 1; i < orbits.length; i++) {
    assert(orbits[i] > orbits[i - 1], `orbit ${i} not greater than ${i - 1}`);
  }

  // Known limitation (deferred to spacer integration, not desired final
  // behavior): once k is clamped to 0.9, the realized mutual-Hill separation
  // of the clamped pair can fall BELOW floorMutualHill. This test pins that
  // clamp behavior so a future fix is a deliberate, visible change.
  const rh = mutualHillRadius(
    masses[0],
    masses[1],
    orbits[0],
    orbits[1],
    starMassSolar,
  );
  const realizedSpacingInMutualHill = (orbits[1] - orbits[0]) / rh;
  assert(
    realizedSpacingInMutualHill < SPACING_CFG.floorMutualHill,
    `expected clamp to undershoot the floor, got ${realizedSpacingInMutualHill}`,
  );
});

Deno.test("nextSpacedOrbit: matches spaceOrbits' per-step output exactly (same RNG draw)", () => {
  const masses = [1, 2, 5];
  const rngA = new RNG(11);
  const viaSpaceOrbits = spaceOrbits(rngA, masses, 0.1, 1, SPACING_CFG);

  const rngB = new RNG(11);
  const step1 = nextSpacedOrbit(
    rngB,
    masses[0],
    masses[1],
    0.1,
    1,
    SPACING_CFG,
  );
  const step2 = nextSpacedOrbit(
    rngB,
    masses[1],
    masses[2],
    step1,
    1,
    SPACING_CFG,
  );

  assertAlmostEquals(step1, viaSpaceOrbits[1], 1e-12);
  assertAlmostEquals(step2, viaSpaceOrbits[2], 1e-12);
});

Deno.test("nextSpacedOrbit: outer orbit is always greater than inner", () => {
  const rng = new RNG(21);
  const next = nextSpacedOrbit(rng, 1, 1, 1.0, 1, SPACING_CFG);
  assert(next > 1.0, `expected outer orbit > 1.0 AU, got ${next}`);
});

Deno.test("routeAroundReservedOrbits: passes candidate through unchanged when far from every reserved giant", () => {
  const rng = new RNG(1);
  const orbitAU = routeAroundReservedOrbits(rng, 1.0, 1, 1, [{
    orbitAU: 50,
    mass: 300,
  }], SPACING_CFG);
  assertEquals(orbitAU, 1.0);
});

Deno.test("routeAroundReservedOrbits: pushes a candidate that lands inside a giant's Hill sphere outward past it", () => {
  const rng = new RNG(2);
  const reserved = [{ orbitAU: 1.0, mass: 300 }];
  // A candidate landing exactly on the giant's orbit is deep inside its Hill sphere.
  const routed = routeAroundReservedOrbits(
    rng,
    1.0,
    1,
    1,
    reserved,
    SPACING_CFG,
  );
  assert(routed > 1.0, `expected routed orbit > 1.0, got ${routed}`);
  const mutualHill = mutualHillRadius(1, 300, routed, 1.0, 1);
  const sepInMutualHill = Math.abs(routed - 1.0) / mutualHill;
  assert(
    sepInMutualHill >= SPACING_CFG.floorMutualHill - 1e-6,
    `routed orbit still inside the giant's Hill sphere: sep=${sepInMutualHill}`,
  );
});

Deno.test("routeAroundReservedOrbits: routes around multiple giants in ascending order", () => {
  const rng = new RNG(3);
  const reserved = [{ orbitAU: 1.0, mass: 300 }, { orbitAU: 1.05, mass: 300 }];
  const routed = routeAroundReservedOrbits(
    rng,
    1.0,
    1,
    1,
    reserved,
    SPACING_CFG,
  );
  for (const giant of reserved) {
    const mutualHill = mutualHillRadius(
      1,
      giant.mass,
      routed,
      giant.orbitAU,
      1,
    );
    const sepInMutualHill = Math.abs(routed - giant.orbitAU) / mutualHill;
    assert(
      sepInMutualHill >= SPACING_CFG.floorMutualHill - 1e-6,
      `routed orbit ${routed} still inside giant at ${giant.orbitAU}'s Hill sphere`,
    );
  }
});

Deno.test("resolveOverlaps: leaves an already-valid sequence unchanged", () => {
  const rng = new RNG(4);
  const ordered = [{ orbitAU: 0.1, mass: 1 }, { orbitAU: 1.0, mass: 1 }, {
    orbitAU: 5.0,
    mass: 1,
  }];
  const orbits = resolveOverlaps(rng, ordered, 1, SPACING_CFG);
  assertEquals(orbits, [0.1, 1.0, 5.0]);
});

Deno.test("resolveOverlaps: pushes an artificially-overlapping pair apart to at least the mutual-Hill floor", () => {
  const rng = new RNG(5);
  // 0.1 and 0.1001 AU are far too close for two 300 M⊕ giants.
  const ordered = [{ orbitAU: 0.1, mass: 300 }, { orbitAU: 0.1001, mass: 300 }];
  const orbits = resolveOverlaps(rng, ordered, 1, SPACING_CFG);
  const mutualHill = mutualHillRadius(300, 300, orbits[0], orbits[1], 1);
  const sepInMutualHill = (orbits[1] - orbits[0]) / mutualHill;
  assert(
    sepInMutualHill >= SPACING_CFG.floorMutualHill - 1e-6,
    `still sub-floor after resolveOverlaps: sep=${sepInMutualHill}`,
  );
});

Deno.test("resolveOverlaps: returns the same-length array in the same order", () => {
  const rng = new RNG(6);
  const ordered = [{ orbitAU: 1, mass: 1 }, { orbitAU: 2, mass: 1 }, {
    orbitAU: 3,
    mass: 1,
  }, { orbitAU: 4, mass: 1 }];
  const orbits = resolveOverlaps(rng, ordered, 1, SPACING_CFG);
  assertEquals(orbits.length, 4);
  for (let i = 1; i < orbits.length; i++) assert(orbits[i] > orbits[i - 1]);
});
