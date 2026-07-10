import { assertEquals } from "@std/assert";
import { mulberry32 } from "./rng.ts";
import {
  buildIrregularPolygon,
  buildSeededBlobs,
  buildSeededCracks,
} from "./features.ts";

Deno.test("buildSeededBlobs: returns exactly `count` blobs", () => {
  const blobs = buildSeededBlobs(
    mulberry32(1),
    6,
    0.1,
    0.5,
    0.05,
    0.1,
    0,
    0.15,
    false,
  );
  assertEquals(blobs.length, 6);
});

Deno.test("buildSeededBlobs: dist/size stay within the requested bounds", () => {
  const blobs = buildSeededBlobs(
    mulberry32(2),
    20,
    0.1,
    0.5,
    0.05,
    0.1,
    0,
    0.1,
    false,
  );
  for (const b of blobs) {
    if (b.dist < 0.1 || b.dist > 0.5) {
      throw new Error(`dist out of range: ${b.dist}`);
    }
    if (b.size < 0.05 || b.size > 0.1) {
      throw new Error(`size out of range: ${b.size}`);
    }
  }
});

Deno.test("buildSeededBlobs: alwaysFirst pins the first threshold to exactly 0", () => {
  const blobs = buildSeededBlobs(
    mulberry32(3),
    4,
    0.1,
    0.5,
    0.05,
    0.1,
    0.2,
    0.15,
    true,
  );
  assertEquals(blobs[0].threshold, 0);
});

Deno.test("buildSeededBlobs: same seed produces the same list", () => {
  const a = buildSeededBlobs(
    mulberry32(9),
    5,
    0.1,
    0.5,
    0.05,
    0.1,
    0,
    0.1,
    false,
  );
  const b = buildSeededBlobs(
    mulberry32(9),
    5,
    0.1,
    0.5,
    0.05,
    0.1,
    0,
    0.1,
    false,
  );
  assertEquals(a, b);
});

Deno.test("buildSeededCracks: returns exactly `count` cracks with distances in range", () => {
  const cracks = buildSeededCracks(mulberry32(4), 4, 0.1, 0.5, 1.5, 0, 0.15);
  assertEquals(cracks.length, 4);
  for (const c of cracks) {
    if (c.d0 < 0.1 || c.d0 > 0.5) throw new Error(`d0 out of range: ${c.d0}`);
  }
});

Deno.test("buildIrregularPolygon: returns exactly `vertexCount` vertices evenly spaced in angle", () => {
  const verts = buildIrregularPolygon(mulberry32(5), 10, 1);
  assertEquals(verts.length, 10);
  for (let i = 0; i < 10; i++) {
    const expected = (i / 10) * Math.PI * 2;
    if (Math.abs(verts[i].angle - expected) > 1e-9) {
      throw new Error(`vertex ${i} angle mismatch`);
    }
  }
});

Deno.test("buildIrregularPolygon: wobble=0 produces a perfect circle (r === 1 everywhere)", () => {
  const verts = buildIrregularPolygon(mulberry32(6), 8, 0);
  for (const v of verts) assertEquals(v.r, 1);
});
