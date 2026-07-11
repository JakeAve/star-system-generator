import { assert, assertEquals } from "@std/assert";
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
