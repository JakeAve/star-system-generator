import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { M_EARTH_IN_SOLAR } from "./generator.ts";
import {
  drawDynamicalSpacing,
  mutualHillRadius,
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
