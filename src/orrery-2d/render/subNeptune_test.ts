import { assertEquals } from "@std/assert";
import { ClimateClass } from "../../core/types.ts";
import { buildSubNeptuneGeometry } from "./subNeptune.ts";

Deno.test("buildSubNeptuneGeometry: deterministic for the same seed+climate", () => {
  const a = buildSubNeptuneGeometry(11, ClimateClass.Hot);
  const b = buildSubNeptuneGeometry(11, ClimateClass.Hot);
  assertEquals(a, b);
});

Deno.test("buildSubNeptuneGeometry: only Lava/Hot get a photoevaporation tail", () => {
  assertEquals(buildSubNeptuneGeometry(2, ClimateClass.Warm).tail.length, 0);
  assertEquals(
    buildSubNeptuneGeometry(2, ClimateClass.Temperate).tail.length,
    0,
  );
  assertEquals(buildSubNeptuneGeometry(2, ClimateClass.Frozen).tail.length, 0);
  if (buildSubNeptuneGeometry(2, ClimateClass.Hot).tail.length === 0) {
    throw new Error("Hot should have a tail");
  }
  if (buildSubNeptuneGeometry(2, ClimateClass.Lava).tail.length === 0) {
    throw new Error("Lava should have a tail");
  }
});

Deno.test("buildSubNeptuneGeometry: always has exactly 3 haze bands regardless of climate", () => {
  for (const climate of [ClimateClass.Lava, ClimateClass.Frozen]) {
    assertEquals(buildSubNeptuneGeometry(3, climate).bands.length, 3);
  }
});
