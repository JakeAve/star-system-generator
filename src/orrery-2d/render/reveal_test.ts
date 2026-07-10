import { assertEquals } from "@std/assert";
import { clamp01, revealAlpha, zoomT } from "./reveal.ts";

Deno.test("clamp01: clamps below 0 and above 1", () => {
  assertEquals(clamp01(-0.5), 0);
  assertEquals(clamp01(1.5), 1);
  assertEquals(clamp01(0.3), 0.3);
});

Deno.test("revealAlpha: 0 before threshold, 1 once width past it", () => {
  // Uses exact binary fractions (0.25/0.5/0.625/0.75) throughout so the
  // arithmetic has no IEEE754 rounding error — 0.7 - 0.5 (etc.) is NOT
  // exact in floating point and would make this assertion flaky.
  assertEquals(revealAlpha(0.25, 0.5, 0.25), 0);
  assertEquals(revealAlpha(0.5, 0.5, 0.25), 0);
  assertEquals(revealAlpha(0.75, 0.5, 0.25), 1);
  assertEquals(revealAlpha(0.625, 0.5, 0.25), 0.5);
});

Deno.test("zoomT: 0 at or below minPx, 1 at or above maxPx", () => {
  assertEquals(zoomT(1, 5, 6, 70), 0);
  assertEquals(zoomT(1, 70, 6, 70), 1);
  assertEquals(zoomT(1, 100, 6, 70), 1);
});

Deno.test("zoomT: monotonically increases with camScale * visualR", () => {
  const low = zoomT(1, 20, 6, 70);
  const high = zoomT(2, 20, 6, 70);
  if (!(high > low)) throw new Error(`expected ${high} > ${low}`);
});
