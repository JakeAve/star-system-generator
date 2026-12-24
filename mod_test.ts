import { classifyStructural, ClimateClass, equilibriumTempK } from "./mod.ts";
import { assert, assertEquals } from "@std/assert";

Deno.test("mod.ts exports the classifier API", () => {
  assert(typeof classifyStructural === "function");
  assert(typeof equilibriumTempK === "function");
  assert(ClimateClass.Temperate === "temperate");
});

Deno.test("mod.ts exports the Lagrange physics API", async () => {
  const mod = await import("./mod.ts");
  assertEquals(typeof mod.massRatio, "function");
  assertEquals(typeof mod.hillRadiusAu, "function");
  assertEquals(typeof mod.isLagrangeStable, "function");
  assertEquals(typeof mod.lagrangePointStates, "function");
  assertEquals(typeof mod.createEphemeris, "function");
  assertEquals(typeof mod.orbitPeriodDays, "function");
  assertEquals(typeof mod.M_EARTH_KG, "number");
  assertEquals(typeof mod.M_SUN_KG, "number");
  assertEquals(typeof mod.muBody, "function");
  assertEquals(typeof mod.muStar, "function");
});
