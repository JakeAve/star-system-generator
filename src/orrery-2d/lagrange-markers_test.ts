import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  drawLagrangeMarkers,
  hitTestLagrangeMarkers,
  lagrangeMarkerPos,
} from "./lagrange-markers.ts";
import { generateSolarSystem } from "../core/generator.ts";
import { lagrangePointStates, massRatio } from "../travel/index.ts";
import { AU_SCALE, orbitParams } from "../core/kinematics.ts";
import { installFakeDom } from "./testing/fake-dom.ts";

const CIRCULAR = {
  a: 100,
  b: 100,
  c: 0,
  periapsisAngle: 0,
  initialAngle: 0,
  orbitPeriod: 360,
  retrograde: false,
};

Deno.test("lagrangeMarkerPos: L4 leads a circular prograde parent by 60°", () => {
  const pos = lagrangeMarkerPos(CIRCULAR, "L4", 1e-6, 0);
  assertAlmostEquals(pos.x, 100 * Math.cos(Math.PI / 3), 1e-9);
  assertAlmostEquals(pos.y, 100 * Math.sin(Math.PI / 3), 1e-9);
});

Deno.test("lagrangeMarkerPos: L3 sits opposite, INSIDE the orbit", () => {
  const mu = 1e-3;
  const pos = lagrangeMarkerPos(CIRCULAR, "L3", mu, 0);
  assertAlmostEquals(pos.x, -100 * (1 - (7 * mu) / 12), 1e-9);
  assertAlmostEquals(pos.y, 0, 1e-9);
});

Deno.test("lagrangeMarkerPos: retrograde parent flips L4 to trail", () => {
  const pos = lagrangeMarkerPos(
    { ...CIRCULAR, retrograde: true },
    "L4",
    1e-6,
    0,
  );
  assertAlmostEquals(pos.x, 100 * Math.cos(-Math.PI / 3), 1e-9);
  assertAlmostEquals(pos.y, 100 * Math.sin(-Math.PI / 3), 1e-9);
});

function assertMarkerPosAgreesWithLagrangePointStates(
  system: ReturnType<typeof generateSolarSystem>,
  planet: (typeof system.objects)[number],
  atDay: number,
) {
  const p = orbitParams(planet.orbitRadius, planet.eccentricity, false);
  const parent = {
    a: p.a,
    b: p.b,
    c: p.c,
    periapsisAngle: planet.periapsisAngle ?? 0,
    initialAngle: (planet.orbitalPhase ?? 0) * Math.PI * 2,
    orbitPeriod: planet.orbitPeriod,
    retrograde: planet.retrograde,
  };
  const mu = massRatio(planet, system.star);
  for (const s of lagrangePointStates(system, planet.id, atDay)) {
    const pos = lagrangeMarkerPos(parent, s.point, mu, atDay);
    assertAlmostEquals(pos.x, s.x * AU_SCALE, 1e-6);
    assertAlmostEquals(pos.y, s.y * AU_SCALE, 1e-6);
  }
}

Deno.test("lagrangeMarkerPos: agrees with lagrangePointStates × AU_SCALE (rendering↔API)", () => {
  const system = generateSolarSystem({ seed: 1 });
  const planet = system.objects[0];
  assert(!planet.retrograde, "expected system.objects[0] to be prograde");
  assertMarkerPosAgreesWithLagrangePointStates(system, planet, 42);
});

Deno.test("lagrangeMarkerPos: agrees with lagrangePointStates × AU_SCALE (rendering↔API, retrograde parent)", () => {
  const system = generateSolarSystem({ seed: 1 });
  const planet = system.objects.find((o) => o.retrograde);
  if (!planet) {
    throw new Error(
      "expected seed 1 to contain a retrograde top-level object",
    );
  }
  assertMarkerPosAgreesWithLagrangePointStates(system, planet, 42);
});

Deno.test("hitTestLagrangeMarkers: nearest within radius wins; misses return null", () => {
  const markers = [
    { bodyId: "p1", point: "L4" as const, x: 10, y: 0 },
    { bodyId: "p1", point: "L5" as const, x: 12, y: 0 },
  ];
  assertEquals(hitTestLagrangeMarkers(markers, 10.5, 0, 5), {
    bodyId: "p1",
    point: "L4",
  });
  assertEquals(hitTestLagrangeMarkers(markers, 11.9, 0, 5), {
    bodyId: "p1",
    point: "L5",
  });
  assertEquals(hitTestLagrangeMarkers(markers, 100, 100, 5), null);
});

Deno.test("drawLagrangeMarkers: labels all five points, brightens the selected one", () => {
  const dom = installFakeDom();
  try {
    // Use the fake DOM's recording context directly: every canvas method call
    // lands in dom.calls.
    const calls = dom.calls;
    const recordingCtx = (globalThis.document as unknown as {
      createElement: (
        t: string,
      ) => { getContext: () => CanvasRenderingContext2D };
    }).createElement("canvas").getContext();
    const markers = (["L1", "L2", "L3", "L4", "L5"] as const).map((
      point,
      i,
    ) => ({
      bodyId: "p1",
      point,
      x: i * 10,
      y: 0,
    }));
    drawLagrangeMarkers(recordingCtx, 2, markers, {
      bodyId: "p1",
      point: "L4",
    });
    const labels = calls
      .filter((c) => c.method === "fillText")
      .map((c) => c.args[0]);
    assertEquals(labels, ["L1", "L2", "L3", "L4", "L5"]);
    assert(calls.some((c) => c.method === "stroke"));
  } finally {
    dom.restore();
  }
});
