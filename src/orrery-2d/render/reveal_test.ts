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

Deno.test("zoomT: reaches exactly 1 at the camera's scale cap, for any visualR", () => {
  // A tiny floor-sized body, a mid-sized planet, and a large gas giant all
  // reach full zoom-reveal progress once the camera hits its actual max —
  // the bug this replaced: comparing against a fixed absolute pixel target
  // meant small bodies could never reach it even at max camera zoom.
  assertEquals(zoomT(500, 0.015), 1);
  assertEquals(zoomT(500, 0.03), 1);
  assertEquals(zoomT(500, 0.07), 1);
});

Deno.test("zoomT: 0 for a body still far below minPx on screen", () => {
  assertEquals(zoomT(1, 0.015), 0);
  assertEquals(zoomT(10, 0.015), 0);
});

Deno.test("zoomT: monotonically increases with camScale for a fixed visualR", () => {
  const low = zoomT(100, 0.02);
  const high = zoomT(300, 0.02);
  if (!(high > low)) throw new Error(`expected ${high} > ${low}`);
});

Deno.test("zoomT: clamps gracefully even if camScale exceeds the cap", () => {
  assertEquals(zoomT(600, 0.02), 1);
});
