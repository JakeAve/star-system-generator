import { assertEquals } from "@std/assert";
import { ClimateClass } from "../../core/types.ts";
import { buildGiantGeometry } from "./giants.ts";

Deno.test("buildGiantGeometry: deterministic for the same seed+climate", () => {
  const a = buildGiantGeometry(10, ClimateClass.Warm);
  const b = buildGiantGeometry(10, ClimateClass.Warm);
  assertEquals(a, b);
});

Deno.test("buildGiantGeometry: band count is between 5 and 7", () => {
  for (let seed = 0; seed < 50; seed++) {
    const g = buildGiantGeometry(seed, ClimateClass.Temperate);
    if (g.bands.length < 5 || g.bands.length > 7) {
      throw new Error(`band count out of range: ${g.bands.length}`);
    }
  }
});

Deno.test("buildGiantGeometry: hueDeg stays within ±12 degrees", () => {
  for (let seed = 0; seed < 50; seed++) {
    const g = buildGiantGeometry(seed, ClimateClass.Frozen);
    if (g.hueDeg < -12 || g.hueDeg > 12) {
      throw new Error(`hueDeg out of range: ${g.hueDeg}`);
    }
  }
});

Deno.test("buildGiantGeometry: only Lava/Hot climates get thermal glow streaks", () => {
  assertEquals(buildGiantGeometry(1, ClimateClass.Warm).glowStreaks.length, 0);
  assertEquals(
    buildGiantGeometry(1, ClimateClass.Temperate).glowStreaks.length,
    0,
  );
  assertEquals(
    buildGiantGeometry(1, ClimateClass.Frozen).glowStreaks.length,
    0,
  );
  if (buildGiantGeometry(1, ClimateClass.Hot).glowStreaks.length === 0) {
    throw new Error("Hot should have glow streaks");
  }
  if (buildGiantGeometry(1, ClimateClass.Lava).glowStreaks.length === 0) {
    throw new Error("Lava should have glow streaks");
  }
});
