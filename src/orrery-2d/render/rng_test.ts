import { assertEquals, assertNotEquals } from "@std/assert";
import { mulberry32, seedFromId } from "./rng.ts";

Deno.test("mulberry32: same seed produces the same sequence", () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  assertEquals(a(), b());
  assertEquals(a(), b());
  assertEquals(a(), b());
});

Deno.test("mulberry32: output stays within [0, 1)", () => {
  const rand = mulberry32(7);
  for (let i = 0; i < 200; i++) {
    const v = rand();
    if (v < 0 || v >= 1) throw new Error(`out of range: ${v}`);
  }
});

Deno.test("seedFromId: deterministic for the same id and salt", () => {
  assertEquals(seedFromId("obj_1"), seedFromId("obj_1"));
  assertEquals(seedFromId("obj_1", 5), seedFromId("obj_1", 5));
});

Deno.test("seedFromId: different ids produce different seeds", () => {
  assertNotEquals(seedFromId("obj_1"), seedFromId("obj_2"));
});

Deno.test("seedFromId: different salts on the same id produce different seeds", () => {
  assertNotEquals(seedFromId("obj_1", 0), seedFromId("obj_1", 1));
});
