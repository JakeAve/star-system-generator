import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createCanvasOrrery } from "./engine.ts";
import { installFakeDom } from "./testing/fake-dom.ts";
import { generateSolarSystem } from "../core/generator.ts";
import { massRatio } from "../travel/index.ts";
import { lagrangeMarkerPos } from "./lagrange-markers.ts";
import { orbitParams } from "../core/kinematics.ts";

Deno.test("createCanvasOrrery is a factory function", () => {
  assertEquals(typeof createCanvasOrrery, "function");
});

Deno.test("createCanvasOrrery throws clearly when given no container", () => {
  let threw = false;
  try {
    // deno-lint-ignore no-explicit-any
    (createCanvasOrrery as any)(null);
  } catch (_e) {
    threw = true;
  }
  assertEquals(threw, true);
});

Deno.test("getObjectWorldPos: star at origin, planet non-null, unknown id null", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const orrery = createCanvasOrrery(dom.container);
    orrery.setSystem(system);
    dom.pumpFrame(0);
    dom.pumpFrame(16); // first pump only seeds lastTime; second updates positions
    assertEquals(orrery.getObjectWorldPos(system.star.id), { x: 0, y: 0 });
    const planetPos = orrery.getObjectWorldPos(system.objects[0].id);
    if (!planetPos) throw new Error("expected a position for a known planet");
    assert(Math.hypot(planetPos.x, planetPos.y) > 0);
    assertEquals(orrery.getObjectWorldPos("no-such-id"), null);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("drawOverlay: called each frame with the camera scale, after the world render", () => {
  const dom = installFakeDom();
  try {
    const seen: number[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      drawOverlay: (_ctx, scale) => seen.push(scale),
    });
    orrery.setSystem(generateSolarSystem({ seed: 1 }));
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    assertEquals(seen.length, 1); // the first pump only seeds lastTime
    assert(seen[0] > 0);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

function firstPlanetId(system: ReturnType<typeof generateSolarSystem>): string {
  return system.objects[0].id;
}

Deno.test("setLagrangeMarkers: draws five labeled markers for a planet; ignores star/moon/unknown ids", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const orrery = createCanvasOrrery(dom.container);
    orrery.setSystem(system);
    const withMoons = system.objects.find((o) => o.moons.length > 0);
    orrery.setLagrangeMarkers([
      firstPlanetId(system),
      system.star.id, // ignored: star
      ...(withMoons ? [withMoons.moons[0].id] : []), // ignored: moon (deferred)
      "no-such-id", // ignored: unknown
    ]);
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    const labels = dom.calls
      .filter((c) => c.method === "fillText")
      .map((c) => c.args[0])
      .filter((t) => typeof t === "string" && /^L[1-5]$/.test(t));
    assertEquals(labels, ["L1", "L2", "L3", "L4", "L5"]); // exactly one body's markers
    orrery.setLagrangeMarkers([]);
    dom.calls.length = 0;
    dom.pumpFrame(32);
    assertEquals(
      dom.calls.filter((c) =>
        c.method === "fillText" && /^L[1-5]$/.test(String(c.args[0]))
      ).length,
      0,
    );
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("getLagrangeWorldPos: matches the pure marker math; null for moon/star/unknown", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const planet = system.objects[0];
    const orrery = createCanvasOrrery(dom.container);
    orrery.setSystem(system);
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    const got = orrery.getLagrangeWorldPos(planet.id, "L4");
    if (!got) throw new Error("expected a position");
    const p = orbitParams(planet.orbitRadius, planet.eccentricity, false);
    const expected = lagrangeMarkerPos(
      {
        a: p.a,
        b: p.b,
        c: p.c,
        periapsisAngle: planet.periapsisAngle ?? 0,
        initialAngle: (planet.orbitalPhase ?? 0) * Math.PI * 2,
        orbitPeriod: planet.orbitPeriod,
        retrograde: planet.retrograde,
      },
      "L4",
      massRatio(planet, system.star),
      orrery.getCurrentDay(),
    );
    assertAlmostEquals(got.x, expected.x, 1e-9);
    assertAlmostEquals(got.y, expected.y, 1e-9);
    assertEquals(orrery.getLagrangeWorldPos(system.star.id, "L4"), null);
    assertEquals(orrery.getLagrangeWorldPos("no-such-id", "L1"), null);
    const withMoons = system.objects.find((o) => o.moons.length > 0);
    if (withMoons) {
      assertEquals(
        orrery.getLagrangeWorldPos(withMoons.moons[0].id, "L4"),
        null,
      );
    }
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("onLagrangePick: tap on a marker fires it and suppresses onPick", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const planet = system.objects[0];
    const picked: unknown[] = [];
    const bodyPicked: string[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      onLagrangePick: (t) => picked.push(t),
      onPick: (id) => bodyPicked.push(id),
    });
    orrery.setSystem(system);
    orrery.setLagrangeMarkers([planet.id]);
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    // Reconstruct the initial camera exactly as setSystem does, to map the
    // L4 world position to screen coordinates for the synthetic tap.
    const maxR = Math.max(
      1,
      ...system.objects.map((o) => {
        const p = orbitParams(o.orbitRadius, o.eccentricity, false);
        return p.a + Math.abs(p.c);
      }),
    );
    const scale = Math.min(800, 600) / 2 / maxR * 0.8;
    const l4 = orrery.getLagrangeWorldPos(planet.id, "L4")!;
    const sx = l4.x * scale + 800 / 2;
    const sy = l4.y * scale + 600 / 2;
    dom.listeners.get("mousedown")!({ clientX: sx, clientY: sy });
    dom.listeners.get("mouseup")!({ clientX: sx, clientY: sy });
    assertEquals(picked, [{ bodyId: planet.id, point: "L4" }]);
    assertEquals(bodyPicked, []);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setElapsedDays: snaps the sim clock; getCurrentDay reflects it; positions update on next frame", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const orrery = createCanvasOrrery(dom.container);
    orrery.setSystem(system);
    dom.pumpFrame(0);
    orrery.pause();
    const planet = system.objects[0];
    const before = orrery.getObjectWorldPos(planet.id)!;
    orrery.setElapsedDays(planet.orbitPeriod / 2); // half an orbit
    dom.pumpFrame(16);
    assertAlmostEquals(orrery.getCurrentDay(), planet.orbitPeriod / 2, 1e-9);
    const after = orrery.getObjectWorldPos(planet.id)!;
    // Half an orbit later the planet must have moved.
    assert(Math.hypot(after.x - before.x, after.y - before.y) > 0.001);
  } finally {
    dom.restore();
  }
});

Deno.test("setMovers/getMoverWorldPos: orbit mover rings its planet; lagrange mover matches getLagrangeWorldPos; unknown/route skipped", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const planet = system.objects[0];
    const orrery = createCanvasOrrery(dom.container);
    orrery.setSystem(system);
    orrery.setMovers([
      {
        id: "st-1",
        state: {
          kind: "orbit",
          bodyId: planet.id,
          orbitRadiusAu: 0.005,
          phase0: 0,
        },
        color: "#ff0000",
        label: "K",
      },
      {
        id: "st-2",
        state: { kind: "lagrange", bodyId: planet.id, point: "L4" },
      },
      {
        id: "ghost",
        state: {
          kind: "orbit",
          bodyId: "unknown",
          orbitRadiusAu: 1,
          phase0: 0,
        },
      },
    ]);
    dom.pumpFrame(0);
    const planetPos = orrery.getObjectWorldPos(planet.id)!;
    const st1 = orrery.getMoverWorldPos("st-1")!;
    assertAlmostEquals(
      Math.hypot(st1.x - planetPos.x, st1.y - planetPos.y),
      0.005 * 100, // AU_SCALE
      1e-9,
    );
    const st2 = orrery.getMoverWorldPos("st-2")!;
    const l4 = orrery.getLagrangeWorldPos(planet.id, "L4")!;
    assertAlmostEquals(st2.x, l4.x, 1e-9);
    assertAlmostEquals(st2.y, l4.y, 1e-9);
    assertEquals(orrery.getMoverWorldPos("ghost"), null);
    assertEquals(orrery.getMoverWorldPos("nope"), null);
  } finally {
    dom.restore();
  }
});

Deno.test("onMoverPick: tap on a mover fires it and suppresses onPick", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const planet = system.objects[0];
    const picked: string[] = [];
    const bodyPicked: string[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      onMoverPick: (id) => picked.push(id),
      onPick: (id) => bodyPicked.push(id),
    });
    orrery.setSystem(system);
    orrery.setMovers([{
      id: "st-1",
      state: {
        kind: "orbit",
        bodyId: planet.id,
        orbitRadiusAu: 0.005,
        phase0: 0,
      },
    }]);
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    // Reconstruct the initial camera exactly as setSystem does, to map the
    // mover's world position to screen coordinates for the synthetic tap
    // (same mechanism as the onLagrangePick test above).
    const maxR = Math.max(
      1,
      ...system.objects.map((o) => {
        const p = orbitParams(o.orbitRadius, o.eccentricity, false);
        return p.a + Math.abs(p.c);
      }),
    );
    const scale = Math.min(800, 600) / 2 / maxR * 0.8;
    const pos = orrery.getMoverWorldPos("st-1")!;
    const sx = pos.x * scale + 800 / 2;
    const sy = pos.y * scale + 600 / 2;
    dom.listeners.get("mousedown")!({ clientX: sx, clientY: sy });
    dom.listeners.get("mouseup")!({ clientX: sx, clientY: sy });
    assertEquals(picked, ["st-1"]);
    assertEquals(bodyPicked, []);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("zoomBy: scales the camera about its center and clamps", () => {
  const dom = installFakeDom();
  try {
    const seen: number[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      drawOverlay: (_ctx, scale) => seen.push(scale),
    });
    orrery.setSystem(generateSolarSystem({ seed: 1 }));
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    const base = seen.at(-1)!;

    orrery.zoomBy(2);
    dom.pumpFrame(32);
    assertAlmostEquals(seen.at(-1)!, base * 2);

    orrery.zoomBy(0.5);
    dom.pumpFrame(48);
    assertAlmostEquals(seen.at(-1)!, base);

    orrery.zoomBy(1e9);
    dom.pumpFrame(64);
    assertEquals(seen.at(-1), 500);

    orrery.zoomBy(1e-12);
    dom.pumpFrame(80);
    assertEquals(seen.at(-1), 0.01);

    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("resetView: restores the initial whole-system framing", () => {
  const dom = installFakeDom();
  try {
    const seen: number[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      drawOverlay: (_ctx, scale) => seen.push(scale),
    });
    orrery.setSystem(generateSolarSystem({ seed: 1 }));
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    const base = seen.at(-1)!;

    orrery.zoomBy(8);
    dom.pumpFrame(32);
    assert(seen.at(-1)! > base);

    orrery.resetView();
    dom.pumpFrame(48);
    assertAlmostEquals(seen.at(-1)!, base);

    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("resetView: no-op before a system is loaded", () => {
  const dom = installFakeDom();
  try {
    const orrery = createCanvasOrrery(dom.container);
    orrery.resetView(); // must not throw
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setOrbitStyle: visible=false drops the orbit ellipses from each frame; visible=true restores them", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const orrery = createCanvasOrrery(dom.container);
    orrery.setSystem(system);
    const orbiting = system.objects.length +
      system.objects.reduce((n, o) => n + (o.moons?.length ?? 0), 0);
    const frameEllipses = (t: number) => {
      const before = dom.calls.length;
      dom.pumpFrame(t);
      return dom.calls.slice(before).filter((c) => c.method === "ellipse")
        .length;
    };
    dom.pumpFrame(0); // seeds lastTime only
    const shown = frameEllipses(16);
    orrery.setOrbitStyle({ visible: false });
    const hidden = frameEllipses(32);
    assertEquals(shown - hidden, orbiting);
    orrery.setOrbitStyle({ visible: true });
    assertEquals(frameEllipses(48), shown);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("orbitStyle: colors and width reach the canvas; unset and undefined keys keep their value", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const planets = system.objects.length;
    const moons = system.objects.reduce(
      (n, o) => n + (o.moons?.length ?? 0),
      0,
    );
    assert(planets > 0 && moons > 0);
    const orrery = createCanvasOrrery(dom.container, {
      orbitStyle: { planet: "red", moon: undefined },
    });
    orrery.setSystem(system);
    dom.pumpFrame(0); // seeds lastTime only
    let time = 0;
    const strokes = (color: string) => {
      const before = dom.calls.length;
      dom.pumpFrame(time += 16);
      return dom.calls.slice(before).filter((c) =>
        c.method === "stroke" && c.strokeStyle === color
      );
    };
    const base = strokes("red");
    assertEquals(base.length, planets);
    assertEquals(strokes("#0a2a2a").length, moons);

    orrery.setOrbitStyle({
      planet: undefined,
      moon: "lime",
      width: 3,
      visible: undefined,
    });
    const wide = strokes("red");
    assertEquals(wide.length, planets);
    assertEquals(strokes("lime").length, moons);
    assertAlmostEquals(
      wide[0].lineWidth as number,
      3 * (base[0].lineWidth as number),
    );

    orrery.setOrbitStyle({ width: 0 });
    assertEquals(strokes("red").length, 0);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});
