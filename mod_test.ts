import { classifyStructural, ClimateClass, equilibriumTempK } from "./mod.ts";
import { assert } from "@std/assert";

Deno.test("mod.ts exports the classifier API", () => {
  assert(typeof classifyStructural === "function");
  assert(typeof equilibriumTempK === "function");
  assert(ClimateClass.Temperate === "temperate");
});
