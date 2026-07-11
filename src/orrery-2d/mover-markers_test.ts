import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  drawMovers,
  hitTestMovers,
  moverMarkerPos,
  type MoverWorldPos,
} from "./mover-markers.ts";
import { installFakeDom } from "./testing/fake-dom.ts";
import { AU_SCALE } from "../core/kinematics.ts";
import { muStar } from "../travel/units.ts";
import { orbitPeriodDays } from "../travel/movers.ts";

// A star anchor sitting at the origin, mass 1 M☉.
const STAR_ANCHOR = {
  worldX: 0,
  worldY: 0,
  isStar: true,
  isMoon: false,
  massSolar: 1,
  massEarths: 0,
};

Deno.test("moverMarkerPos orbit: offset = radius·AU_SCALE at phase angle; propagates with the clock", () => {
  const p0 = moverMarkerPos(STAR_ANCHOR, {
    kind: "orbit",
    bodyId: "star",
    orbitRadiusAu: 1.5,
    phase0: 0.25,
  }, 0);
  assertAlmostEquals(p0.x, 0, 1e-9);
  assertAlmostEquals(p0.y, 1.5 * AU_SCALE, 1e-9);
  const half = orbitPeriodDays(muStar(1), 1.5) / 2;
  const p1 = moverMarkerPos(STAR_ANCHOR, {
    kind: "orbit",
    bodyId: "star",
    orbitRadiusAu: 1.5,
    phase0: 0.25,
  }, half);
  assertAlmostEquals(p1.x, -p0.x, 1e-6);
  assertAlmostEquals(p1.y, -p0.y, 1e-6);
});

Deno.test("hitTestMovers: nearest within minHit wins; misses return null", () => {
  const markers: MoverWorldPos[] = [
    { id: "a", x: 0, y: 0 },
    { id: "b", x: 10, y: 0 },
  ];
  assertEquals(hitTestMovers(markers, 1, 0, 5)?.id, "a");
  assertEquals(hitTestMovers(markers, 9, 0, 5)?.id, "b");
  assertEquals(hitTestMovers(markers, 100, 100, 5), null);
});

Deno.test("drawMovers: renders without throwing on a fake ctx", () => {
  const dom = installFakeDom();
  try {
    // Use the fake DOM's recording context directly: every canvas method call
    // lands in dom.calls. (Matches lagrange-markers_test.ts's drawing test.)
    const ctx = (globalThis.document as unknown as {
      createElement: (
        t: string,
      ) => { getContext: () => CanvasRenderingContext2D };
    }).createElement("canvas").getContext();
    drawMovers(ctx, 1, [{ id: "a", x: 0, y: 0 }], {
      a: { color: "#ff0000", label: "K" },
    });
  } finally {
    dom.restore();
  }
});
