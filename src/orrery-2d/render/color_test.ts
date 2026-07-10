import { assertEquals } from "@std/assert";
import { hexToRgb, hueShift, rgbToCss, tint } from "./color.ts";

Deno.test("hexToRgb: parses a known hex color exactly", () => {
  assertEquals(hexToRgb("#ff8040"), { r: 255, g: 128, b: 64 });
});

Deno.test("rgbToCss: formats as an rgb() string", () => {
  assertEquals(rgbToCss({ r: 255, g: 128, b: 64 }), "rgb(255,128,64)");
});

Deno.test("tint: adds the amount and clamps at the 0/255 boundaries", () => {
  assertEquals(tint({ r: 250, g: 10, b: 128 }, 20), { r: 255, g: 30, b: 148 });
  assertEquals(tint({ r: 5, g: 200, b: 128 }, -20), { r: 0, g: 180, b: 108 });
});

Deno.test("hueShift: 0 degrees returns the same color (within rounding)", () => {
  const c = hexToRgb("#ff2040");
  const shifted = hueShift(c, 0);
  assertEquals(Math.round(shifted.r), c.r);
  assertEquals(Math.round(shifted.g), c.g);
  assertEquals(Math.round(shifted.b), c.b);
});

Deno.test("hueShift: shifting +90 then -90 returns close to the original", () => {
  const c = hexToRgb("#ff2040");
  const roundTrip = hueShift(hueShift(c, 90), -90);
  const closeEnough = (a: number, b: number) => Math.abs(a - b) <= 2;
  if (
    !closeEnough(roundTrip.r, c.r) ||
    !closeEnough(roundTrip.g, c.g) ||
    !closeEnough(roundTrip.b, c.b)
  ) {
    throw new Error(
      `round-trip drifted: ${JSON.stringify(roundTrip)} vs ${
        JSON.stringify(c)
      }`,
    );
  }
});

Deno.test("hueShift: a red hue shifted +120 degrees reads greenish", () => {
  const red = hexToRgb("#ff0000");
  const shifted = hueShift(red, 120);
  // +120° on pure red (H=0) lands at H=120 (green): g should dominate.
  if (!(shifted.g > shifted.r && shifted.g > shifted.b)) {
    throw new Error(`expected green-dominant, got ${JSON.stringify(shifted)}`);
  }
});
