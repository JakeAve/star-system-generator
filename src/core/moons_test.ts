// src/core/moons_test.ts
import { assertEquals } from "@std/assert";
import { DEFAULT_CONFIG } from "./config.ts";
import { resolveConfig } from "./config-merge.ts";

Deno.test("moonGeneration config: present in DEFAULT_CONFIG with spec'd anchors", () => {
  const mg = DEFAULT_CONFIG.moonGeneration;
  assertEquals(mg.hardGateRocheMultiple, 5);
  assertEquals(mg.tidalRamp, { aMinAU: 0.1, aFullAU: 0.6 });
  assertEquals(mg.giantRegular.budgetMassFractionMedian, 1.5e-4);
  assertEquals(mg.terrestrial.impactMaxParentRadiusRe, 1.6);
});

Deno.test("moonGeneration config: deep-merges via resolveConfig overrides", () => {
  const cfg = resolveConfig({
    moonGeneration: { rings: { probability: 0 } },
  });
  assertEquals(cfg.moonGeneration.rings.probability, 0);
  // untouched sibling survives the merge
  assertEquals(cfg.moonGeneration.rings.brightFraction, 0.15);
});
