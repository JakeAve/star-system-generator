import { assert, assertAlmostEquals } from "@std/assert";
import { M_EARTH_IN_SOLAR } from "./generator.ts";
import { mutualHillRadius } from "./spacing.ts";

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
