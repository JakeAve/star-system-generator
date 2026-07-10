import { assertEquals } from "@std/assert";
import { buildDwarfGeometry } from "./dwarfPlanet.ts";

Deno.test("buildDwarfGeometry: deterministic for the same seed", () => {
  const a = buildDwarfGeometry(15);
  const b = buildDwarfGeometry(15);
  assertEquals(a, b);
});

Deno.test("buildDwarfGeometry: always has exactly 5 craters", () => {
  assertEquals(buildDwarfGeometry(1).craters.length, 5);
});

Deno.test("buildDwarfGeometry: regio threshold is between 0.5 and 0.65", () => {
  for (let seed = 0; seed < 30; seed++) {
    const g = buildDwarfGeometry(seed);
    if (g.regio.threshold < 0.5 || g.regio.threshold > 0.65) {
      throw new Error(`regio threshold out of range: ${g.regio.threshold}`);
    }
  }
});
