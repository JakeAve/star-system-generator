import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createCanvasOrrery, drawAtPx, type PointerInfo } from "./engine.ts";
import { type FakeDom, installFakeDom } from "./testing/fake-dom.ts";
import type { RouteView } from "../view/route-view-model.ts";
import { generateSolarSystem } from "../core/generator.ts";
import { AU_SCALE } from "../core/kinematics.ts";
import { createEphemeris } from "../travel/ephemeris.ts";
import type { SolarSystem } from "../core/types.ts";

/** Where the ephemeris puts a body on the engine's current day, in AU. */
function posAu(
  orrery: { getCurrentDay(): number },
  system: SolarSystem,
  id: string,
) {
  return createEphemeris(system).at(
    { kind: "body", id },
    orrery.getCurrentDay(),
  );
}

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

Deno.test("bodies are where createEphemeris puts them: a tap there hits the star, a planet and a moon, on day 0 and later", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const planet = system.objects.find((o) => o.moons.length > 0)!;
    const moon = planet.moons[0];
    const taps: PointerInfo[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      onTap: (e) => taps.push(e),
    });
    orrery.setSystem(system);
    orrery.pause();
    dom.pumpFrame(0);
    for (const day of [0, 137.25]) {
      orrery.setTime(day);
      dom.pumpFrame(16);
      for (const id of [system.star.id, planet.id, moon.id]) {
        const p = orrery.toCanvas(posAu(orrery, system, id));
        dom.listeners.get("mousedown")!({ clientX: p.x, clientY: p.y });
        dom.listeners.get("mouseup")!({ clientX: p.x, clientY: p.y });
        assertEquals(taps.at(-1)!.hit, { kind: "body", id }, `day ${day}`);
      }
    }
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("drawOverlay: called once per frame with the zoom as px per AU", () => {
  const dom = installFakeDom();
  try {
    const seen: number[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      drawOverlay: (_ctx, frame) => seen.push(frame.pxPerAu),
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

/** A loaded, paused orrery with pointer hooks recording into arrays. */
function pointerRig(dom: FakeDom) {
  const system = generateSolarSystem({ seed: 1 });
  const taps: PointerInfo[] = [];
  const moves: (PointerInfo | null)[] = [];
  const orrery = createCanvasOrrery(dom.container, {
    onTap: (e) => taps.push(e),
    onPointerMove: (e) => moves.push(e),
  });
  orrery.setSystem(system);
  orrery.pause();
  dom.pumpFrame(0);
  dom.pumpFrame(16);
  const fire = (type: string, x: number, y: number) =>
    dom.listeners.get(type)!({ clientX: x, clientY: y });
  const tap = (x: number, y: number) => {
    fire("mousedown", x, y);
    fire("mouseup", x, y);
    return taps.at(-1)!;
  };
  const planet = system.objects[0];
  // Canvas point of a planet: unlike the star it is off-centre and small.
  const planetAt = () => orrery.toCanvas(posAu(orrery, system, planet.id));
  return { system, planet, planetAt, orrery, taps, moves, fire, tap };
}

Deno.test("onTap: hit is a body, null for empty space, and a route wins over a body; au is the tapped point", () => {
  const dom = installFakeDom();
  try {
    const { system, planet, planetAt, orrery, taps, tap } = pointerRig(dom);
    const p = planetAt();
    const au = posAu(orrery, system, planet.id);

    const onBody = tap(p.x, p.y);
    assertEquals(onBody.hit, { kind: "body", id: planet.id });
    assertAlmostEquals(onBody.canvas.x, p.x, 1e-9);
    assertAlmostEquals(onBody.canvas.y, p.y, 1e-9);
    assertAlmostEquals(onBody.au.x, au.x, 1e-9);
    assertAlmostEquals(onBody.au.y, au.y, 1e-9);

    const empty = tap(1, 1); // corner: outside the fitted system
    assertEquals(empty.hit, null);
    assertEquals(empty.canvas, { x: 1, y: 1 });
    const back = orrery.toCanvas(empty.au);
    assertAlmostEquals(back.x, 1, 1e-9);
    assertAlmostEquals(back.y, 1, 1e-9);

    // A leg through the planet (route views are in world units).
    const w = { x: au.x * AU_SCALE, y: au.y * AU_SCALE };
    const leg = { points: [{ x: w.x - 5, y: w.y }, { x: w.x + 5, y: w.y }] };
    orrery.setRoutes([
      { id: "r1", legs: [leg], nodes: [], ghosts: [] } as unknown as RouteView,
    ]);
    const onRoute = tap(p.x, p.y).hit;
    assert(onRoute?.kind === "route");
    assertEquals(onRoute.target.kind, "leg");
    assertEquals(onRoute.target.routeId, "r1");

    orrery.setRoutes([]);
    assertEquals(tap(p.x, p.y).hit, { kind: "body", id: planet.id });
    assertEquals(taps.length, 4);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("onTap: a canvas offset from the viewport origin picks the same body", () => {
  const dom = installFakeDom();
  try {
    const { planet, planetAt, tap } = pointerRig(dom);
    const p = planetAt();
    const plain = tap(p.x, p.y);
    dom.canvasRect.left = 120;
    dom.canvasRect.top = 45;
    const offset = tap(p.x + 120, p.y + 45);
    assertEquals(offset.hit, { kind: "body", id: planet.id });
    // Not exact: the offset is added and subtracted in floating point.
    assertAlmostEquals(offset.canvas.x, plain.canvas.x, 1e-9);
    assertAlmostEquals(offset.canvas.y, plain.canvas.y, 1e-9);
    assertAlmostEquals(offset.au.x, plain.au.x, 1e-9);
    assertAlmostEquals(offset.au.y, plain.au.y, 1e-9);
  } finally {
    dom.restore();
  }
});

Deno.test("onPointerMove: fires with hit on every move, not while dragging, and null on leave", () => {
  const dom = installFakeDom();
  try {
    const { planet, planetAt, orrery, taps, moves, fire } = pointerRig(dom);
    const p = planetAt();
    fire("mousemove", p.x, p.y);
    fire("mousemove", 1, 1);
    assertEquals(moves.map((m) => m?.hit), [
      { kind: "body", id: planet.id },
      null,
    ]);
    assertEquals(moves[1]?.canvas, { x: 1, y: 1 });

    fire("mousedown", 400, 300);
    fire("mousemove", 450, 330);
    fire("mouseup", 450, 330);
    assertEquals(moves.length, 2); // a drag pans; it is not hover
    assertEquals(taps.length, 0); // nor a tap

    dom.listeners.get("mouseleave")!(undefined);
    assertEquals(moves.at(-1), null);
    assertEquals(moves.length, 3);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("toCanvas and toAu round-trip under zoom and pan; the star maps to the camera centre", () => {
  const dom = installFakeDom();
  try {
    const { orrery, fire } = pointerRig(dom);
    assertEquals(orrery.toCanvas({ x: 0, y: 0 }), { x: 400, y: 300 });
    orrery.zoomBy(2.5);
    fire("mousedown", 400, 300);
    fire("mousemove", 470, 260);
    fire("mouseup", 470, 260);
    assertEquals(orrery.toCanvas({ x: 0, y: 0 }), { x: 470, y: 260 });
    for (const p of [{ x: 0, y: 0 }, { x: 123, y: 456 }, { x: 799, y: 1 }]) {
      const back = orrery.toCanvas(orrery.toAu(p));
      assertAlmostEquals(back.x, p.x, 1e-9);
      assertAlmostEquals(back.y, p.y, 1e-9);
    }
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setTime: snaps the sim clock; getCurrentDay reflects it; positions update on next frame", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const taps: PointerInfo[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      onTap: (e) => taps.push(e),
    });
    const tapAt = (au: { x: number; y: number }) => {
      const p = orrery.toCanvas(au);
      dom.listeners.get("mousedown")!({ clientX: p.x, clientY: p.y });
      dom.listeners.get("mouseup")!({ clientX: p.x, clientY: p.y });
      return taps.at(-1)!.hit;
    };
    orrery.setSystem(system);
    dom.pumpFrame(0);
    orrery.pause();
    dom.pumpFrame(8); // first pump only seeds lastTime; this one places bodies
    const planet = system.objects[0];
    const before = posAu(orrery, system, planet.id);
    assertEquals(tapAt(before), { kind: "body", id: planet.id });
    orrery.setTime(planet.orbitPeriod / 2); // half an orbit
    dom.pumpFrame(16);
    assertAlmostEquals(orrery.getCurrentDay(), planet.orbitPeriod / 2, 1e-9);
    const after = posAu(orrery, system, planet.id);
    // Half an orbit later the planet has moved: it is under a tap at its new
    // place and no longer under one at the old.
    assert(Math.hypot(after.x - before.x, after.y - before.y) > 0.001);
    assertEquals(tapAt(after), { kind: "body", id: planet.id });
    assertEquals(tapAt(before), { kind: "body", id: system.star.id });
  } finally {
    dom.restore();
  }
});

Deno.test("zoomBy: scales the camera about its center and clamps", () => {
  const dom = installFakeDom();
  try {
    const seen: number[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      drawOverlay: (_ctx, frame) => seen.push(frame.pxPerAu),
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
    assertEquals(seen.at(-1), 500 * AU_SCALE);

    orrery.zoomBy(1e-12);
    dom.pumpFrame(80);
    assertEquals(seen.at(-1), 0.01 * AU_SCALE);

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
      drawOverlay: (_ctx, frame) => seen.push(frame.pxPerAu),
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

/** Camera of the last world render, read back from the recorded transform. */
function lastCamera(dom: ReturnType<typeof installFakeDom>) {
  const [scale, , , , tx, ty] = dom.calls.findLast((c) =>
    c.method === "setTransform" && c.args[0] !== 1
  )!.args as number[];
  return { scale, x: (800 / 2 - tx) / scale, y: (600 / 2 - ty) / scale };
}

Deno.test("setSystem swap: keeps camera, day, pause and time scale, and the loop runs once per frame", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const [removed, kept] = system.objects;
    let frames = 0;
    const taps: PointerInfo[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      drawOverlay: () => frames++,
      onTap: (e) => taps.push(e),
    });
    const tapAt = (au: { x: number; y: number }) => {
      const p = orrery.toCanvas(au);
      dom.listeners.get("mousedown")!({ clientX: p.x, clientY: p.y });
      dom.listeners.get("mouseup")!({ clientX: p.x, clientY: p.y });
      return taps.at(-1)!.hit;
    };
    orrery.setSystem(system);
    dom.pumpFrame(0);
    orrery.zoomBy(3);
    dom.listeners.get("mousedown")!({ clientX: 400, clientY: 300 });
    dom.listeners.get("mousemove")!({ clientX: 450, clientY: 330 });
    dom.listeners.get("mouseup")!({ clientX: 450, clientY: 330 });
    orrery.setTime(100);
    orrery.pause();
    orrery.setTimeScale(7);
    dom.pumpFrame(16);
    const before = lastCamera(dom);
    assert(before.x !== 0 && before.y !== 0);
    frames = 0;

    orrery.setSystem({ ...system, objects: system.objects.slice(1) });
    // Positions come from the current clock straight away, not next frame.
    // The removed body is no longer under a tap where it was; the kept one is
    // under a tap where the ephemeris puts it on day 100.
    assert(orrery.getCurrentDay() === 100);
    assertEquals(tapAt(posAu(orrery, system, kept.id)), {
      kind: "body",
      id: kept.id,
    });
    const gone = tapAt(posAu(orrery, system, removed.id));
    assert(!(gone?.kind === "body" && gone.id === removed.id));

    dom.pumpFrame(32);
    assertEquals(frames, 1); // 0: frame timestamp reset; 2: loop double-started
    assertEquals(lastCamera(dom), before);
    assertEquals(orrery.getCurrentDay(), 100); // still paused

    orrery.resume();
    dom.pumpFrame(132);
    assertAlmostEquals(orrery.getCurrentDay(), 100 + 0.1 * 7);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setSystem swap: highlight survives by id and drops ids that are gone", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const orrery = createCanvasOrrery(dom.container);
    orrery.setSystem(system);
    orrery.setHighlight([system.objects[0].id, system.objects[1].id]);
    dom.pumpFrame(0); // seeds lastTime only
    let time = 0;
    const rings = () => {
      const from = dom.calls.length;
      dom.pumpFrame(time += 16);
      return dom.calls.slice(from).filter((c) =>
        c.method === "stroke" && c.strokeStyle === "#7fdfff"
      ).length;
    };
    assertEquals(rings(), 2);
    orrery.setSystem({ ...system, objects: system.objects.slice(1) });
    assertEquals(rings(), 1);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setSystem swap: a lock set mid-fly tracks the surviving body; onLockBreak fires when every target is gone", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const target = system.objects[1];
    let lockBreaks = 0;
    const orrery = createCanvasOrrery(dom.container, {
      onLockBreak: () => lockBreaks++,
      drawOverlay: () => {},
    });
    orrery.setSystem(system);
    dom.pumpFrame(0);
    orrery.focus([target.id], "lock");
    orrery.setSystem({ ...system, objects: system.objects.slice(1) });
    // Frame delta clamps at 0.1s, so the 1.5s fly needs 15+ frames.
    for (let i = 1; i <= 20; i++) dom.pumpFrame(i * 100);
    const cam = lastCamera(dom);
    const pos = posAu(orrery, system, target.id);
    assertAlmostEquals(cam.x, pos.x * AU_SCALE); // camera is in world units
    assertAlmostEquals(cam.y, pos.y * AU_SCALE);
    assertEquals(lockBreaks, 0);

    orrery.setSystem({ ...system, objects: [system.objects[0]] });
    assertEquals(lockBreaks, 1);
    dom.pumpFrame(2100); // an empty lock must not throw or move the camera
    assertAlmostEquals(lastCamera(dom).x, cam.x);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setSystem first load: keeps a day and pause set before it, and still fits the view", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const planet = system.objects.find((o) => o.moons.length > 0)!;
    const taps: PointerInfo[] = [];
    const plain = createCanvasOrrery(dom.container, { drawOverlay: () => {} });
    plain.setSystem(system);
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    const fitted = lastCamera(dom);
    plain.dispose();

    const orrery = createCanvasOrrery(dom.container, {
      drawOverlay: () => {},
      onTap: (e) => taps.push(e),
    });
    const at = (day: number) =>
      createEphemeris(system).at({ kind: "body", id: planet.id }, day);
    // A route through where the planet is on day 180, set before the load.
    const w = { x: at(180).x * AU_SCALE, y: at(180).y * AU_SCALE };
    const leg = { points: [{ x: w.x - 5, y: w.y }, { x: w.x + 5, y: w.y }] };
    orrery.setRoutes([
      { id: "r1", legs: [leg], nodes: [], ghosts: [] } as unknown as RouteView,
    ]);
    orrery.setTime(180);
    orrery.pause();
    orrery.setSystem(system);
    assertEquals(orrery.getCurrentDay(), 180);
    dom.pumpFrame(0);
    dom.pumpFrame(1000);
    assertEquals(orrery.getCurrentDay(), 180); // still paused
    assertEquals(lastCamera(dom), fitted);
    const tap = (au: { x: number; y: number }) => {
      const p = orrery.toCanvas(au);
      dom.listeners.get("mousedown")!({ clientX: p.x, clientY: p.y });
      dom.listeners.get("mouseup")!({ clientX: p.x, clientY: p.y });
      return taps.at(-1)!.hit;
    };
    assertEquals(tap(at(180))?.kind, "route"); // the route survived
    orrery.setRoutes([]);
    // Drawn on day 180, not day 0: the planet is under a tap there only.
    assertEquals(tap(at(180)), { kind: "body", id: planet.id });
    const old = tap(at(0));
    assert(!(old?.kind === "body" && old.id === planet.id));
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setSystem first load: keeps a time scale and an animateTo snap made before it", async () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const scaled = createCanvasOrrery(dom.container);
    scaled.setTimeScale(10);
    scaled.setSystem(system);
    dom.pumpFrame(0);
    dom.pumpFrame(1000);
    const tenX = scaled.getCurrentDay();
    scaled.dispose();

    const orrery = createCanvasOrrery(dom.container);
    await orrery.animateTo(9, 1000); // no system: snaps and pauses
    orrery.setSystem(system);
    dom.pumpFrame(0);
    dom.pumpFrame(1000);
    assertEquals(orrery.getCurrentDay(), 9);
    orrery.resume();
    dom.pumpFrame(2000);
    assertAlmostEquals(tenX, (orrery.getCurrentDay() - 9) * 10, 1e-9);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setSystem first load: with no calls before it, starts on day 0 and running", () => {
  const dom = installFakeDom();
  try {
    const orrery = createCanvasOrrery(dom.container);
    orrery.setSystem(generateSolarSystem({ seed: 1 }));
    assertEquals(orrery.getCurrentDay(), 0);
    dom.pumpFrame(0);
    assertEquals(orrery.getCurrentDay(), 0);
    dom.pumpFrame(1000);
    assert(orrery.getCurrentDay() > 0);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setSystem: null resets the clock; a day and pause set after it survive the next load", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const orrery = createCanvasOrrery(dom.container);
    orrery.setTime(180);
    orrery.pause();
    orrery.setSystem(null); // clears what was set before it
    orrery.setSystem(system);
    dom.pumpFrame(0);
    assertEquals(orrery.getCurrentDay(), 0);
    dom.pumpFrame(1000);
    assert(orrery.getCurrentDay() > 0);

    orrery.setSystem(null);
    orrery.setTime(180);
    orrery.pause();
    orrery.setSystem(system);
    dom.pumpFrame(2000);
    dom.pumpFrame(3000);
    assertEquals(orrery.getCurrentDay(), 180);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("setSystem: null clears everything, and the next load fits the whole system again", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const orrery = createCanvasOrrery(dom.container, { drawOverlay: () => {} });
    orrery.setSystem(system);
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    const fitted = lastCamera(dom);
    orrery.zoomBy(5);
    orrery.pause();
    orrery.setTime(50);

    orrery.setSystem(null);
    assertEquals(orrery.getCurrentDay(), 0);
    assertEquals(dom.calls.at(-1)!.method, "fillText");
    const idle = dom.calls.length;
    dom.pumpFrame(32);
    assertEquals(dom.calls.length, idle); // loop stopped

    orrery.setSystem(system); // same seed: the starfield must come back too
    dom.pumpFrame(48);
    const from = dom.calls.length;
    dom.pumpFrame(64);
    assertEquals(lastCamera(dom), fitted);
    assert(orrery.getCurrentDay() > 0); // unpaused
    const frame = dom.calls.slice(from);
    const starfield = frame.slice(
      0,
      frame.findIndex((c) => c.method === "setTransform" && c.args[0] !== 1),
    );
    assertEquals(
      starfield.filter((c) => c.method === "fillRect").length,
      251, // background + 250 stars
    );
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("draw hooks: each frame draws orbits, underlay, bodies, then overlay last", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const marks: Record<string, number> = {};
    const orrery = createCanvasOrrery(dom.container, {
      orbitStyle: { planet: "red", moon: "lime" },
      drawUnderlay: () => marks.underlay = dom.calls.length,
      drawOverlay: () => marks.overlay = dom.calls.length,
    });
    orrery.setSystem(system);
    orrery.setHighlight([system.objects[0].id]);
    dom.pumpFrame(0); // seeds lastTime only
    const from = dom.calls.length;
    dom.pumpFrame(16);
    const strokes = (color: string) =>
      dom.calls.flatMap((c, i) =>
        i >= from && c.method === "stroke" && c.strokeStyle === color ? [i] : []
      );
    const orbits = [...strokes("red"), ...strokes("lime")];
    const [ring] = strokes("#7fdfff"); // highlight ring, drawn with the bodies
    assert(orbits.length > 0 && ring !== undefined);
    assert(Math.max(...orbits) < marks.underlay);
    assert(marks.underlay < ring);
    assert(ring < marks.overlay);
    // Nothing is drawn after the overlay: only its restore() follows.
    assertEquals(
      dom.calls.slice(marks.overlay).map((c) => c.method),
      ["restore"],
    );
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("draw hooks: frame.day is the engine clock, running or paused; width and height are the canvas size", () => {
  const dom = installFakeDom();
  try {
    const days: number[] = [];
    const hook = (_ctx: unknown, frame: { day: number }) => {
      assertEquals(frame.day, orrery.getCurrentDay());
      days.push(frame.day);
    };
    const orrery = createCanvasOrrery(dom.container, {
      drawUnderlay: (ctx, frame) => {
        hook(ctx, frame);
        assertEquals([frame.width, frame.height], [800, 600]);
      },
      drawOverlay: hook,
    });
    orrery.setSystem(generateSolarSystem({ seed: 1 }));
    orrery.setTimeScale(10);
    dom.pumpFrame(0);
    dom.pumpFrame(50);
    dom.pumpFrame(100);
    assertEquals(days.length, 4); // two hooks, two drawn frames
    assertEquals(days[0], days[1]); // both hooks see the same day
    assertAlmostEquals(days[0], 0.5);
    assertAlmostEquals(days[2], 1);
    orrery.pause();
    orrery.setTime(42);
    dom.pumpFrame(150);
    assertEquals(days.slice(4), [42, 42]);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("draw hooks: the context maps AU to the canvas point where the engine draws a body", () => {
  const dom = installFakeDom();
  try {
    const system = generateSolarSystem({ seed: 1 });
    const planet = system.objects[0];
    const marks: number[] = [];
    const mark = () => marks.push(dom.calls.length);
    const orrery = createCanvasOrrery(dom.container, {
      drawUnderlay: mark,
      drawOverlay: mark,
    });
    orrery.setSystem(system);
    orrery.setHighlight([planet.id]);
    orrery.setTime(planet.orbitPeriod / 3);
    orrery.pause();
    dom.pumpFrame(0);
    // Off-centre and zoomed, so a wrong origin or scale cannot pass.
    orrery.zoomBy(2.5);
    dom.listeners.get("mousedown")!({ clientX: 400, clientY: 300 });
    dom.listeners.get("mousemove")!({ clientX: 470, clientY: 260 });
    dom.listeners.get("mouseup")!({ clientX: 470, clientY: 260 });
    const from = dom.calls.length;
    dom.pumpFrame(16);

    const argsBefore = (method: string, index: number) =>
      dom.calls.slice(0, index).findLast((c) => c.method === method)!
        .args as number[];
    // Where the engine put the body: its own transform, then the translate to
    // the body that precedes the highlight ring.
    const ring = dom.calls.findIndex((c, i) =>
      i >= from && c.method === "stroke" && c.strokeStyle === "#7fdfff"
    );
    const [a, , , d, e, f] = argsBefore("setTransform", ring);
    const [worldX, worldY] = argsBefore("translate", ring);
    const drawn = { x: a * worldX + e, y: d * worldY + f };

    const au = posAu(orrery, system, planet.id);
    // toCanvas agrees with the engine's own drawing, and so with the hooks.
    assertAlmostEquals(orrery.toCanvas(au).x, drawn.x, 1e-6);
    assertAlmostEquals(orrery.toCanvas(au).y, drawn.y, 1e-6);
    assertEquals(marks.length, 2);
    for (const index of marks) {
      // Each hook's matrix, as recorded: setTransform then scale.
      const [ha, , , hd, he, hf] = argsBefore("setTransform", index);
      const [sx, sy] = argsBefore("scale", index);
      assertAlmostEquals(ha * sx * au.x + he, drawn.x, 1e-6);
      assertAlmostEquals(hd * sy * au.y + hf, drawn.y, 1e-6);
    }
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("draw hooks: frame.pxPerAu follows zoomBy", () => {
  const dom = installFakeDom();
  try {
    const seen: number[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      drawUnderlay: (_ctx, frame) => seen.push(frame.pxPerAu),
    });
    orrery.setSystem(generateSolarSystem({ seed: 1 }));
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    orrery.zoomBy(4);
    dom.pumpFrame(32);
    assert(seen[0] > 0);
    assertAlmostEquals(seen[1], seen[0] * 4);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("draw hooks: styling set in one hook is gone once it returns", () => {
  const dom = installFakeDom();
  try {
    // lineDashOffset: a property the engine never sets itself.
    const seen: unknown[] = [];
    const orrery = createCanvasOrrery(dom.container, {
      drawUnderlay: (ctx) => {
        seen.push(ctx.lineDashOffset);
        ctx.lineDashOffset = 7;
        ctx.fillStyle = "hotpink";
      },
      drawOverlay: (ctx) => {
        seen.push(ctx.lineDashOffset, ctx.fillStyle === "hotpink");
        ctx.lineDashOffset = 9;
      },
    });
    orrery.setSystem(generateSolarSystem({ seed: 1 }));
    dom.pumpFrame(0);
    dom.pumpFrame(16);
    dom.pumpFrame(32);
    // The fake context returns a recorder function for a property never set.
    assertEquals(seen.map((v) => typeof v === "function" ? "unset" : v), [
      "unset",
      "unset",
      false,
      "unset",
      "unset",
      false,
    ]);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

/** A loaded orrery at day 0 with two frames pumped; the last frame is at 16ms. */
function clockRig(dom: FakeDom) {
  const system = generateSolarSystem({ seed: 1 });
  const orrery = createCanvasOrrery(dom.container);
  orrery.setSystem(system);
  orrery.pause();
  dom.pumpFrame(0);
  dom.pumpFrame(16);
  return { system, orrery };
}

/** True once `p` has settled, without waiting on it. */
async function settled(p: Promise<void>): Promise<boolean> {
  let done = false;
  p.then(() => done = true);
  await Promise.resolve();
  await Promise.resolve();
  return done;
}

Deno.test("animateTo: linear over wall-clock time, lands exactly on day, ends paused, resolves, leaves timeScale alone", async () => {
  const dom = installFakeDom();
  try {
    const { orrery } = clockRig(dom);
    orrery.setTimeScale(5);
    const p = orrery.animateTo(10.1, 1000);
    dom.pumpFrame(100); // the first frame after the call starts the clock
    assertEquals(orrery.getCurrentDay(), 0);
    dom.pumpFrame(600); // half the duration, in one gap far over the 0.1s clamp
    assertAlmostEquals(orrery.getCurrentDay(), 5.05, 1e-9);
    assertEquals(await settled(p), false);
    orrery.setTimeScale(7); // changes nothing until the animation ends
    dom.pumpFrame(850);
    assertAlmostEquals(orrery.getCurrentDay(), 7.575, 1e-9);
    dom.pumpFrame(1150); // past the end: no overshoot
    assertEquals(orrery.getCurrentDay(), 10.1);
    await p;
    dom.pumpFrame(1250);
    assertEquals(orrery.getCurrentDay(), 10.1); // paused
    orrery.resume();
    dom.pumpFrame(1350); // 0.1s at the scale set meanwhile
    assertAlmostEquals(orrery.getCurrentDay(), 10.8, 1e-9);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("animateTo: one frame gap as long as the duration finishes it", async () => {
  const dom = installFakeDom();
  try {
    const { orrery } = clockRig(dom);
    const p = orrery.animateTo(30, 1000);
    dom.pumpFrame(100);
    dom.pumpFrame(1100);
    assertEquals(orrery.getCurrentDay(), 30);
    await p;
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("animateTo: started before the first frame of a load still runs", async () => {
  const dom = installFakeDom();
  try {
    const orrery = createCanvasOrrery(dom.container);
    orrery.setSystem(generateSolarSystem({ seed: 1 }));
    const p = orrery.animateTo(4, 100);
    dom.pumpFrame(0);
    dom.pumpFrame(50);
    assertAlmostEquals(orrery.getCurrentDay(), 2, 1e-9);
    dom.pumpFrame(100);
    assertEquals(orrery.getCurrentDay(), 4);
    await p;
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("animateTo: snaps, pauses and resolves at once with no system, a day not ahead, or no duration", async () => {
  const dom = installFakeDom();
  try {
    const empty = createCanvasOrrery(dom.container);
    await empty.animateTo(9, 1000); // no frame loop: must not hang
    assertEquals(empty.getCurrentDay(), 9);
    empty.dispose();

    const { orrery } = clockRig(dom);
    let t = 16;
    const assertPausedOn = (day: number) => {
      assertEquals(orrery.getCurrentDay(), day);
      dom.pumpFrame(t += 100);
      assertEquals(orrery.getCurrentDay(), day);
    };
    for (const durationMs of [0, -5, NaN]) {
      orrery.resume();
      const day = orrery.getCurrentDay() + 20;
      await orrery.animateTo(day, durationMs);
      assertPausedOn(day);
    }
    orrery.resume();
    await orrery.animateTo(3, 1000); // behind the clock
    assertPausedOn(3);
    orrery.resume();
    await orrery.animateTo(3, 1000); // already there
    assertPausedOn(3);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("animateTo: a second animateTo, setTime, pause, resume, setSystem(null) and dispose each cancel and resolve it", async () => {
  const dom = installFakeDom();
  try {
    /** An animation to day 10 stopped half way, at day 5 on frame 600. */
    const halfWay = () => {
      const rig = clockRig(dom);
      rig.orrery.setTimeScale(2);
      const p = rig.orrery.animateTo(10, 1000);
      dom.pumpFrame(100);
      dom.pumpFrame(600);
      assertAlmostEquals(rig.orrery.getCurrentDay(), 5, 1e-9);
      return { ...rig, p };
    };

    { // pause: stays where it was
      const { orrery, p } = halfWay();
      orrery.pause();
      await p;
      dom.pumpFrame(700);
      assertAlmostEquals(orrery.getCurrentDay(), 5, 1e-9);
      orrery.dispose();
    }
    { // resume: runs on at the time scale from where it was
      const { orrery, p } = halfWay();
      orrery.resume();
      await p;
      dom.pumpFrame(700);
      assertAlmostEquals(orrery.getCurrentDay(), 5.2, 1e-9);
      orrery.dispose();
    }
    { // setTime: the snapped day wins, still paused
      const { orrery, p } = halfWay();
      orrery.setTime(2);
      await p;
      dom.pumpFrame(700);
      assertEquals(orrery.getCurrentDay(), 2);
      orrery.dispose();
    }
    { // a second animateTo takes over from the current day
      const { orrery, p } = halfWay();
      const p2 = orrery.animateTo(7, 200);
      await p;
      dom.pumpFrame(700);
      dom.pumpFrame(800);
      assertAlmostEquals(orrery.getCurrentDay(), 6, 1e-9);
      dom.pumpFrame(900);
      assertEquals(orrery.getCurrentDay(), 7);
      await p2;
      orrery.dispose();
    }
    { // setSystem(null)
      const { orrery, p } = halfWay();
      orrery.setSystem(null);
      await p;
      orrery.dispose();
    }
    { // dispose
      const { orrery, p } = halfWay();
      orrery.dispose();
      await p;
    }
  } finally {
    dom.restore();
  }
});

Deno.test("animateTo: a body swap mid-animation does not cancel it", async () => {
  const dom = installFakeDom();
  try {
    const { system, orrery } = clockRig(dom);
    const p = orrery.animateTo(10, 1000);
    dom.pumpFrame(100);
    dom.pumpFrame(600);
    orrery.setSystem({ ...system, objects: system.objects.slice(1) });
    assertEquals(await settled(p), false);
    dom.pumpFrame(850);
    assertAlmostEquals(orrery.getCurrentDay(), 7.5, 1e-9);
    dom.pumpFrame(1100);
    assertEquals(orrery.getCurrentDay(), 10);
    await p;
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("drawAtPx: in a hook, the origin lands at toCanvas(posAu) and 10 units are 10 px at two zooms", () => {
  const dom = installFakeDom();
  try {
    const at = { x: 1.3, y: -0.7 };
    let slice: typeof dom.calls = [];
    const orrery = createCanvasOrrery(dom.container, {
      drawOverlay: (ctx, frame) => {
        // The hook's own matrix is the last setTransform and scale before it.
        const hook = ["setTransform", "scale"].map((m) =>
          dom.calls.findLast((c) => c.method === m)!
        );
        const from = dom.calls.length;
        drawAtPx(ctx, frame.pxPerAu, at, () => {
          slice = [...hook, ...dom.calls.slice(from)];
        });
      },
    });
    orrery.setSystem(generateSolarSystem({ seed: 1 }));
    orrery.pause();
    dom.pumpFrame(0);
    // Off-centre, so a wrong origin cannot pass.
    dom.listeners.get("mousedown")!({ clientX: 400, clientY: 300 });
    dom.listeners.get("mousemove")!({ clientX: 470, clientY: 260 });
    dom.listeners.get("mouseup")!({ clientX: 470, clientY: 260 });
    const scales: number[] = [];
    for (const zoom of [1, 3.5]) {
      orrery.zoomBy(zoom);
      dom.pumpFrame(16);
      assertEquals(
        slice.map((c) => c.method),
        ["setTransform", "scale", "save", "translate", "scale"],
      );
      const [[a, , , d, e, f], [sx, sy], , [tx, ty], [px, py]] = slice.map(
        (c) => c.args as number[],
      );
      // 10 units along x and y inside draw, in canvas px.
      assertAlmostEquals(a * sx * px * 10, 10, 1e-9);
      assertAlmostEquals(d * sy * py * 10, 10, 1e-9);
      const want = orrery.toCanvas(at);
      assertAlmostEquals(a * sx * tx + e, want.x, 1e-6);
      assertAlmostEquals(d * sy * ty + f, want.y, 1e-6);
      scales.push(a * sx);
    }
    assertAlmostEquals(scales[1], scales[0] * 3.5);
    orrery.dispose();
  } finally {
    dom.restore();
  }
});

Deno.test("drawAtPx: restores the context when draw throws", () => {
  const dom = installFakeDom();
  try {
    const ctx = document.createElement("canvas").getContext("2d")!;
    let thrown: unknown;
    try {
      drawAtPx(ctx, 50, { x: 1, y: 2 }, () => {
        throw new Error("boom");
      });
    } catch (e) {
      thrown = e;
    }
    assert(thrown instanceof Error && thrown.message === "boom");
    assertEquals(dom.calls.at(-1)!.method, "restore");
  } finally {
    dom.restore();
  }
});
