import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createCanvasOrrery } from "./engine.ts";
import { installFakeDom } from "./testing/fake-dom.ts";
import { generateSolarSystem } from "../core/generator.ts";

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

Deno.test("onPick: tap on a body fires it with the body id; tap on empty space does not", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const picked: string[] = [];
    const space: number[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      onPick: (id) => picked.push(id),
      onSpacePick: (au) => space.push(au),
    });
    orrery.setSystem(system);
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    const tap = (clientX: number, clientY: number) => {
      dom.listeners.get("mousedown")!({ clientX, clientY });
      dom.listeners.get("mouseup")!({ clientX, clientY });
    };
    tap(800 / 2, 600 / 2); // the star sits at the canvas center
    assertEquals(picked, [system.star.id]);
    assertEquals(space, []);
    tap(1, 1); // corner: outside the fitted system
    assertEquals(picked, [system.star.id]);
    assertEquals(space.length, 1);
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
