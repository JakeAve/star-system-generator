import { assertEquals } from "@std/assert";
import { moonRenderKind } from "./moons.ts";

Deno.test("moonRenderKind: regular and impact both reuse terrestrial", () => {
  assertEquals(moonRenderKind("regular"), "terrestrial");
  assertEquals(moonRenderKind("impact"), "terrestrial");
});

Deno.test("moonRenderKind: moonlet and irregular each map to their own asteroid variant", () => {
  assertEquals(moonRenderKind("moonlet"), "asteroidMoonlet");
  assertEquals(moonRenderKind("irregular"), "asteroidIrregular");
});

Deno.test("moonRenderKind: binary reuses the dwarf-planet style", () => {
  assertEquals(moonRenderKind("binary"), "dwarfStyle");
});
