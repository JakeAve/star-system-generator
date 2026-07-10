import { assertEquals, assertStrictEquals } from "@std/assert";
import { createGeometryCache } from "./geometryCache.ts";

Deno.test("geometryCache: builds once per id and memoizes the result", () => {
  const cache = createGeometryCache<{ n: number }>();
  let buildCount = 0;
  const build = () => {
    buildCount++;
    return { n: buildCount };
  };
  const first = cache.getOrBuild("body_1", build);
  const second = cache.getOrBuild("body_1", build);
  assertStrictEquals(first, second);
  assertEquals(buildCount, 1);
});

Deno.test("geometryCache: different ids get independently built results", () => {
  const cache = createGeometryCache<{ n: number }>();
  let buildCount = 0;
  const build = () => ({ n: ++buildCount });
  const a = cache.getOrBuild("body_a", build);
  const b = cache.getOrBuild("body_b", build);
  assertEquals(buildCount, 2);
  assertEquals(a, { n: 1 });
  assertEquals(b, { n: 2 });
});

Deno.test("geometryCache: clear() forces a rebuild on the next call", () => {
  const cache = createGeometryCache<{ n: number }>();
  let buildCount = 0;
  const build = () => ({ n: ++buildCount });
  cache.getOrBuild("body_1", build);
  cache.clear();
  cache.getOrBuild("body_1", build);
  assertEquals(buildCount, 2);
});
