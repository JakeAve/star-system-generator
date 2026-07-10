import { assertEquals } from "@std/assert";
import { buildCometGeometry, cometCloseness } from "./comet.ts";

Deno.test("cometCloseness: at periapsis distance, closeness is 1", () => {
  // a=100, c=40 -> periapsis = a-c = 60
  assertEquals(cometCloseness(100, 40, 60, 0), 1);
});

Deno.test("cometCloseness: at aphelion distance, closeness is 0", () => {
  // aphelion = a+c = 140
  assertEquals(cometCloseness(100, 40, 140, 0), 0);
});

Deno.test("cometCloseness: at the midpoint distance, closeness is 0.5", () => {
  assertEquals(cometCloseness(100, 40, 100, 0), 0.5);
});

Deno.test("cometCloseness: a circular orbit (c=0) always returns 0.5", () => {
  assertEquals(cometCloseness(100, 0, 100, 0), 0.5);
  assertEquals(cometCloseness(100, 0, 0, 100), 0.5);
});

Deno.test("cometCloseness: clamps to [0,1] even past the orbit's extremes", () => {
  assertEquals(cometCloseness(100, 40, 50, 0), 1);
  assertEquals(cometCloseness(100, 40, 200, 0), 0);
});

Deno.test("buildCometGeometry: deterministic for the same seed", () => {
  const a = buildCometGeometry(8);
  const b = buildCometGeometry(8);
  assertEquals(a, b);
});

Deno.test("buildCometGeometry: fixed particle counts (14 dust, 10 ion)", () => {
  const g = buildCometGeometry(1);
  assertEquals(g.dustParticles.length, 14);
  assertEquals(g.ionParticles.length, 10);
});
