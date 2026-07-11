import { assert, assertAlmostEquals, assertThrows } from "@std/assert";
import { moverPosition } from "./movers.ts";
import { lagrangePointStates } from "./index.ts";
import { computeOrbit } from "../orbit/index.ts";
import { generateSolarSystem } from "../core/generator.ts";

const system = generateSolarSystem({ seed: 1 });
const planet = system.objects.find((o) => o.moons.length > 0) ??
  system.objects[0];

Deno.test("moverPosition orbit: star anchor at atDay 0 sits at phase0 on the circle", () => {
  const pos = moverPosition(system, {
    kind: "orbit",
    bodyId: system.star.id,
    orbitRadiusAu: 1.5,
    phase0: 0.25,
  }, 0);
  assertAlmostEquals(pos.x, 0, 1e-9);
  assertAlmostEquals(pos.y, 1.5, 1e-9);
});

Deno.test("moverPosition orbit: period agrees with computeOrbit — half a period is the antipode", () => {
  const state = {
    kind: "orbit" as const,
    bodyId: system.star.id,
    orbitRadiusAu: 2,
    phase0: 0,
  };
  const r = computeOrbit(system.star, { value: 2, unit: "AU" }, system);
  if (!r.applicable) throw new Error("star orbit must be applicable");
  const p0 = moverPosition(system, state, 0);
  const pHalf = moverPosition(system, state, r.periodDays / 2);
  assertAlmostEquals(pHalf.x, -p0.x, 1e-6);
  assertAlmostEquals(pHalf.y, -p0.y, 1e-6);
});

Deno.test("moverPosition orbit: planet anchor rides the moving planet", () => {
  const rAu = 0.005;
  const day = 40;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const p1 = moverPosition(system, {
    kind: "orbit",
    bodyId: planet.id,
    orbitRadiusAu: rAu,
    phase0: 0,
  }, day);
  // The mover must sit within rAu of the planet's own propagated position:
  // derive the planet position by placing a zero-radius mover on it.
  const pl = moverPosition(system, {
    kind: "orbit",
    bodyId: planet.id,
    orbitRadiusAu: 0,
    phase0: 0,
  }, day);
  assert(near(Math.hypot(p1.x - pl.x, p1.y - pl.y), rAu));
});

Deno.test("moverPosition orbit: moon anchor resolves the moon→planet→star chain", () => {
  const withMoon = system.objects.find((o) => o.moons.length > 0);
  if (!withMoon) return; // seed 1 is expected to have moons; guard anyway
  const moon = withMoon.moons[0];
  const rAu = 0.0002;
  const pos = moverPosition(system, {
    kind: "orbit",
    bodyId: moon.id,
    orbitRadiusAu: rAu,
    phase0: 0.5,
  }, 10);
  const moonPos = moverPosition(system, {
    kind: "orbit",
    bodyId: moon.id,
    orbitRadiusAu: 0,
    phase0: 0,
  }, 10);
  assertAlmostEquals(
    Math.hypot(pos.x - moonPos.x, pos.y - moonPos.y),
    rAu,
    1e-12,
  );
});

Deno.test("moverPosition lagrange: exact agreement with lagrangePointStates", () => {
  const day = 123;
  const states = lagrangePointStates(system, planet.id, day);
  for (const s of states) {
    const pos = moverPosition(system, {
      kind: "lagrange",
      bodyId: planet.id,
      point: s.point,
    }, day);
    assertAlmostEquals(pos.x, s.x, 1e-12);
    assertAlmostEquals(pos.y, s.y, 1e-12);
  }
});

Deno.test("moverPosition: route kind throws not-implemented; unknown body throws", () => {
  assertThrows(
    () =>
      moverPosition(
        system,
        // deno-lint-ignore no-explicit-any
        { kind: "route", route: {} as any },
        0,
      ),
    Error,
    "not implemented",
  );
  assertThrows(
    () =>
      moverPosition(system, {
        kind: "orbit",
        bodyId: "nope",
        orbitRadiusAu: 1,
        phase0: 0,
      }, 0),
    Error,
    "unknown body",
  );
});
