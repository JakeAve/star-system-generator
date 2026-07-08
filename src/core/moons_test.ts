// src/core/moons_test.ts
import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { DEFAULT_CONFIG } from "./config.ts";
import { resolveConfig } from "./config-merge.ts";
import {
  hillRadiusAU,
  passesHardGate,
  rocheLimitPlanetRadii,
  samplePoisson,
  samplePowerLawRadius,
  tidalCapacity,
} from "./moons.ts";
import { RNG } from "./rng.ts";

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

Deno.test("rocheLimitPlanetRadii: fluid coefficient, density scaling", () => {
  // equal densities → exactly 2.44 planet radii
  assertAlmostEquals(rocheLimitPlanetRadii(0.5, 0.5), 2.44, 1e-9);
  // Saturn-ish (ρ 0.125) with icy ring particles (0.16): 2.44·(0.125/0.16)^⅓ ≈ 2.25
  assertAlmostEquals(rocheLimitPlanetRadii(0.125, 0.16), 2.2489, 2e-3);
});

Deno.test("hillRadiusAU: Jupiter anchor ≈ 0.34 AU", () => {
  // Jupiter: a=5.2, m=318 M⊕, M★=1 → r_H ≈ 0.345 AU
  const rH = hillRadiusAU(5.2, 318, 1.0);
  assert(rH > 0.33 && rH < 0.36, `r_H ${rH}`);
});

Deno.test("tidalCapacity: ramp endpoints and star-mass normalization", () => {
  const ramp = { aMinAU: 0.1, aFullAU: 0.6 };
  assertEquals(tidalCapacity(0.05, 1.0, ramp), 0);
  assertEquals(tidalCapacity(0.6, 1.0, ramp), 1);
  assertEquals(tidalCapacity(5.0, 1.0, ramp), 1);
  assertAlmostEquals(tidalCapacity(0.35, 1.0, ramp), 0.5, 1e-9);
  // M dwarf (0.125 M☉ → cube root 0.5): a=0.3 normalizes to 0.6 → full capacity
  assertEquals(tidalCapacity(0.3, 0.125, ramp), 1);
});

Deno.test("passesHardGate: hot Jupiter fails, cold Jupiter passes", () => {
  const mg = DEFAULT_CONFIG.moonGeneration;
  const jupiter = { radius: 11, density: 0.24, mass: 319 };
  assert(!passesHardGate({ ...jupiter, orbitAU: 0.04 }, 1.0, mg));
  assert(passesHardGate({ ...jupiter, orbitAU: 5.2 }, 1.0, mg));
});

Deno.test("samplePoisson: mean 0 → 0; sample mean tracks target", () => {
  const rng = new RNG(1);
  assertEquals(samplePoisson(rng, 0), 0);
  let sum = 0;
  for (let i = 0; i < 2000; i++) sum += samplePoisson(rng, 6);
  const mean = sum / 2000;
  assert(mean > 5.5 && mean < 6.5, `poisson mean ${mean}`);
});

Deno.test("samplePowerLawRadius: stays in band, skews small", () => {
  const rng = new RNG(2);
  let small = 0;
  for (let i = 0; i < 2000; i++) {
    const r = samplePowerLawRadius(rng, 0.0016, 0.03);
    assert(r >= 0.0016 && r <= 0.03, `radius ${r}`);
    if (r < 0.0032) small++;
  }
  // N(>D) ∝ D⁻¹ → half the population lies below 2×Dmin
  assert(small > 800 && small < 1200, `small fraction ${small}/2000`);
});
