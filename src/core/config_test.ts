import { assert } from "@std/assert";
import { DEFAULT_CONFIG } from "./config.ts";
import { type GiantEventType, SpectralType } from "./types.ts";

const REAL_EVENT_TYPES: Exclude<GiantEventType, "none">[] = [
  "dynamicallyCold",
  "warmJupiter",
  "hotJupiter",
  "grandTack",
];

Deno.test("config: every real giant event has a valid category/giantCount/targetAU", () => {
  for (const t of REAL_EVENT_TYPES) {
    const def = DEFAULT_CONFIG.giantEvents[t];
    assert(def !== undefined, `Missing giant event definition for ${t}`);
    assert(
      def.category === "stayedPut" || def.category === "migrated",
      `${t} has invalid category ${def.category}`,
    );
    assert(
      def.giantCount.min >= 1 && def.giantCount.max >= def.giantCount.min,
      `${t} has invalid giantCount`,
    );
    assert(
      def.targetAU.max > def.targetAU.min && def.targetAU.min > 0,
      `${t} has invalid targetAU`,
    );
    assert(
      def.giantTypeMix.gasGiant + def.giantTypeMix.iceGiant > 0,
      `${t} has an all-zero giantTypeMix`,
    );
  }
});

Deno.test("config: migrated events have originAU and sweepEffect; stayedPut events have neither", () => {
  for (const t of REAL_EVENT_TYPES) {
    const def = DEFAULT_CONFIG.giantEvents[t];
    if (def.category === "migrated") {
      assert(
        def.originAU !== undefined,
        `${t} is migrated but has no originAU`,
      );
      assert(
        def.sweepEffect !== undefined,
        `${t} is migrated but has no sweepEffect`,
      );
    } else {
      assert(
        def.originAU === undefined,
        `${t} is stayedPut but has an originAU`,
      );
      assert(
        def.sweepEffect === undefined,
        `${t} is stayedPut but has a sweepEffect`,
      );
    }
  }
});

Deno.test("config: noneEventWeight and every giant event weight are non-negative for all spectral types", () => {
  for (const st of Object.values(SpectralType)) {
    assert((DEFAULT_CONFIG.noneEventWeight[st] ?? 0) >= 0);
    for (const t of REAL_EVENT_TYPES) {
      assert((DEFAULT_CONFIG.giantEvents[t].weight[st] ?? 0) >= 0);
    }
  }
});

Deno.test("config: beltGaps has sane, positive thresholds", () => {
  const bg = DEFAULT_CONFIG.beltGaps;
  assert(bg.minGapMutualHill > DEFAULT_CONFIG.dynamicalSpacing.meanMutualHill);
  assert(bg.dwarfPlanetChance >= 0 && bg.dwarfPlanetChance <= 1);
  assert(
    bg.giantAdjacent.baseProbability >= 0 &&
      bg.giantAdjacent.baseProbability <= 1,
  );
  assert(bg.outerEdge.probability >= 0 && bg.outerEdge.probability <= 1);
  assert(bg.outerEdge.widthAU > 0);
});
