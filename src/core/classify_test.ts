import { assertEquals } from "@std/assert";
import { ClimateClass, ObjectType } from "./types.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import {
  classifyStructural,
  climateClassFor,
  equilibriumTempK,
} from "./classify.ts";

const { climate, planetClass } = DEFAULT_CONFIG;

Deno.test("equilibriumTempK: Earth analog (L=1, a=1) ≈ 255 K", () => {
  const t = equilibriumTempK(1, 1, climate);
  // 278.5 * 1 * 1 * (0.7)^0.25 ≈ 254.8 K
  assertEquals(Math.round(t), 255);
});

Deno.test("equilibriumTempK: closer orbit is hotter (∝ a^-1/2)", () => {
  const near = equilibriumTempK(1, 0.25, climate);
  const far = equilibriumTempK(1, 1, climate);
  assertEquals(Math.round(near / far), 2); // a/4 → ×2 temperature
});

Deno.test("climateClassFor: band boundaries", () => {
  assertEquals(climateClassFor(1600, climate), ClimateClass.Lava);
  assertEquals(climateClassFor(1000, climate), ClimateClass.Hot);
  assertEquals(climateClassFor(500, climate), ClimateClass.Warm);
  assertEquals(climateClassFor(255, climate), ClimateClass.Temperate);
  assertEquals(climateClassFor(120, climate), ClimateClass.Frozen);
});

Deno.test("classifyStructural: giants by radius", () => {
  assertEquals(classifyStructural(11, 0.2, planetClass), ObjectType.GasGiant);
  assertEquals(classifyStructural(4, 0.25, planetClass), ObjectType.IceGiant);
});

Deno.test("classifyStructural: small planets split by density then radius", () => {
  // low density → sub-Neptune regardless of being smallish
  assertEquals(
    classifyStructural(2.5, 0.2, planetClass),
    ObjectType.SubNeptune,
  );
  // rocky density, large → super-Earth
  assertEquals(
    classifyStructural(1.5, 0.9, planetClass),
    ObjectType.SuperEarth,
  );
  // rocky density, small → rocky
  assertEquals(
    classifyStructural(0.9, 0.95, planetClass),
    ObjectType.RockyPlanet,
  );
});

Deno.test("climateClassFor: exact threshold boundaries (lavaMinK=1500, hotMinK=700, warmMinK=350, temperateMinK=200)", () => {
  // Lava: >= 1500
  assertEquals(climateClassFor(1500, climate), ClimateClass.Lava);
  // Hot: >= 700, < 1500
  assertEquals(climateClassFor(1499, climate), ClimateClass.Hot);
  assertEquals(climateClassFor(700, climate), ClimateClass.Hot);
  // Warm: >= 350, < 700
  assertEquals(climateClassFor(699, climate), ClimateClass.Warm);
  assertEquals(climateClassFor(350, climate), ClimateClass.Warm);
  // Temperate: >= 200, < 350
  assertEquals(climateClassFor(349, climate), ClimateClass.Temperate);
  assertEquals(climateClassFor(200, climate), ClimateClass.Temperate);
  // Frozen: < 200
  assertEquals(climateClassFor(199, climate), ClimateClass.Frozen);
});

Deno.test("classifyStructural: exact threshold boundaries (giantGasMinR=6.0, giantIceMinR=3.8, superEarthMinR=1.25, rockyDensityMinRho=0.5)", () => {
  // GasGiant: radius >= 6.0
  assertEquals(classifyStructural(6.0, 0.2, planetClass), ObjectType.GasGiant);
  // IceGiant: radius >= 3.8, < 6.0 (density below rocky threshold)
  assertEquals(classifyStructural(5.9, 0.25, planetClass), ObjectType.IceGiant);
  assertEquals(classifyStructural(3.8, 0.25, planetClass), ObjectType.IceGiant);
  // SubNeptune: radius < 3.8, density < 0.5 (rockyDensityMinRho)
  assertEquals(
    classifyStructural(3.7, 0.2, planetClass),
    ObjectType.SubNeptune,
  );
  // SuperEarth: radius >= 1.25, density >= 0.5
  assertEquals(
    classifyStructural(1.25, 0.9, planetClass),
    ObjectType.SuperEarth,
  );
  // RockyPlanet: radius < 1.25, density >= 0.5
  assertEquals(
    classifyStructural(1.24, 0.9, planetClass),
    ObjectType.RockyPlanet,
  );
});

Deno.test("classifyStructural: density threshold at 1.5 R⊕ pins rockyDensityMinRho=0.5", () => {
  // At exactly rockyDensityMinRho=0.5 boundary with radius 1.5 R⊕ (≥ superEarthMinR 1.25)
  // density >= 0.5 → SuperEarth; density < 0.5 → SubNeptune
  assertEquals(
    classifyStructural(1.5, 0.50, planetClass),
    ObjectType.SuperEarth,
  );
  assertEquals(
    classifyStructural(1.5, 0.49, planetClass),
    ObjectType.SubNeptune,
  );
});
