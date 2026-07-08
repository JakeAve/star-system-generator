// src/core/moons_test.ts
import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { DEFAULT_CONFIG } from "./config.ts";
import { resolveConfig } from "./config-merge.ts";
import {
  assignMoonSystem,
  drawDwarfMoons,
  drawGiantRegularSystem,
  drawIrregulars,
  drawMoonlets,
  drawRings,
  drawTerrestrialMoons,
  hillRadiusAU,
  passesHardGate,
  R_EARTH_IN_AU,
  rocheLimitPlanetRadii,
  samplePoisson,
  samplePowerLawRadius,
  tidalCapacity,
} from "./moons.ts";
import { RNG } from "./rng.ts";
import { ObjectType } from "./types.ts";

const CFG = resolveConfig({});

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

Deno.test("giant regular system: total mass within the drawn budget's plausible band", () => {
  // Jupiter-analog, fTide 1. Budget is lognormal median 1.5e-4·318 ≈ 0.048 M⊕,
  // σ 0.5 dex → ±3σ band [budget/10^1.5, budget·10^1.5].
  const rng = new RNG(11);
  const { majors } = drawGiantRegularSystem(rng, 318, 11, 0.345, 2.3, 1, CFG);
  assert(majors.length >= 1, "expected at least one major");
  const total = majors.reduce((s, m) => s + m.mass, 0);
  assert(
    total > 318 * 1.5e-4 / 31.6 && total < 318 * 1.5e-4 * 31.6,
    `total ${total}`,
  );
});

Deno.test("giant regular system: ordered, spaced, capped, low-ecc, prograde", () => {
  const g = CFG.moonGeneration.giantRegular;
  for (let seed = 0; seed < 50; seed++) {
    const rng = new RNG(seed);
    const hillAU = 0.345;
    const { majors } = drawGiantRegularSystem(
      rng,
      318,
      11,
      hillAU,
      2.3,
      1,
      CFG,
    );
    const maxRp = Math.min(
      g.maxPlanetRadii,
      g.maxHillFraction * hillAU / (11 * R_EARTH_IN_AU),
    );
    for (let i = 0; i < majors.length; i++) {
      const m = majors[i];
      assertEquals(m.regime, "regular");
      assertEquals(m.retrograde, false);
      assert(m.eccentricity <= g.eccentricity.max);
      assert(m.radius >= g.crumbFloorRadiusRe, `crumb ${m.radius}`);
      assert(m.orbitPlanetRadii! > 2.3, "inside ring zone");
      assert(
        m.orbitPlanetRadii! <= maxRp + 1e-9,
        `beyond cap ${m.orbitPlanetRadii}`,
      );
      if (i > 0) {
        const prev = majors[i - 1];
        // mutual-Hill floor (masses in M⊕ against the parent's M⊕)
        const c = Math.cbrt((prev.mass + m.mass) / (3 * 318));
        const mutualHillRp = c *
          (prev.orbitPlanetRadii! + m.orbitPlanetRadii!) / 2;
        const sep = m.orbitPlanetRadii! - prev.orbitPlanetRadii!;
        assert(
          sep >= g.mutualHillFloor * mutualHillRp - 1.5e-3,
          `pair ${i} sep ${sep} < floor`,
        );
      }
    }
  }
});

Deno.test("giant regular system: unsatisfiable mutual-Hill floor at maxRp drops residual mass, never creates it", () => {
  // Cramped Hill room (small maxHillFraction) + a strict mutual-Hill floor
  // forces some folded-mass merges to need more clearance than maxRp
  // leaves, hitting the `continue` that drops the residual mass (moons.ts,
  // the branch right after "Out of stable room"). Fixed 5-way jupiter-type
  // split with a tight weight spread keeps shares well above crumbFloor so
  // the (unrelated) crumb-merge early return doesn't confound the signal.
  const tightCfg = resolveConfig({
    moonGeneration: {
      giantRegular: {
        jupiterTypeProbability: 1,
        jupiterType: { count: { min: 5, max: 5 }, maxWeightSpread: 1.2 },
        mutualHillFloor: 15,
        maxHillFraction: 0.02,
      },
    },
  });
  const g = tightCfg.moonGeneration.giantRegular;
  const hillAU = 0.345;
  const maxRp = Math.min(
    g.maxPlanetRadii,
    g.maxHillFraction * hillAU / (11 * R_EARTH_IN_AU),
  );
  let genuineDrops = 0;
  for (let seed = 0; seed < 300; seed++) {
    const rng = new RNG(seed);
    const { majors, budgetPercentile } = drawGiantRegularSystem(
      rng,
      318,
      11,
      hillAU,
      2.3,
      1,
      tightCfg,
    );
    // Recover the drawn budget from the recorded percentile (inverse of the
    // logistic normalPercentile()) so we can check mass is never *created*,
    // only ever lost to drops.
    const z = -Math.log(1 / budgetPercentile - 1) / 1.702;
    const budget = 318 * g.budgetMassFractionMedian *
      Math.pow(10, g.budgetSigmaDex * z);
    const total = majors.reduce((s, m) => s + m.mass, 0);
    assert(
      total <= budget * 1.001,
      `seed ${seed}: emitted mass ${total} exceeds drawn budget ${budget}`,
    );
    if (majors.length >= 2 && total < budget * 0.999) genuineDrops++;
    for (const m of majors) {
      assert(Number.isFinite(m.mass) && m.mass > 0, `seed ${seed}: bad mass`);
      assert(
        Number.isFinite(m.orbitPlanetRadii) &&
          m.orbitPlanetRadii! <= maxRp + 1e-9,
        `seed ${seed}: orbit ${m.orbitPlanetRadii} beyond cap ${maxRp}`,
      );
    }
  }
  // The tight config should force the drop path (majors.length >= 2, so the
  // mutual-Hill-floor check against an inner neighbor actually ran) often
  // enough that this isn't a fluke of one seed.
  assert(
    genuineDrops > 10,
    `expected the drop path to fire repeatedly, got ${genuineDrops}/300`,
  );
});

Deno.test("giant regular system: fTide scales the budget down", () => {
  const a = drawGiantRegularSystem(new RNG(5), 318, 11, 0.345, 2.3, 1, CFG);
  const b = drawGiantRegularSystem(new RNG(5), 318, 11, 0.345, 2.3, 0.05, CFG);
  const totalA = a.majors.reduce((s, m) => s + m.mass, 0);
  const totalB = b.majors.reduce((s, m) => s + m.mass, 0);
  assert(totalB < totalA, `stunted ${totalB} !< ${totalA}`);
});

Deno.test("rings: probability honored, geometry inside the ring-zone Roche limit", () => {
  const never = resolveConfig({
    moonGeneration: { rings: { probability: 0 } },
  });
  assertEquals(drawRings(new RNG(3), 0.18, never), undefined);

  const always = resolveConfig({
    moonGeneration: { rings: { probability: 1 } },
  });
  for (let seed = 0; seed < 30; seed++) {
    const ring = drawRings(new RNG(seed), 0.18, always)!;
    const rocheRp = rocheLimitPlanetRadii(
      0.18,
      always.moonGeneration.ringParticleDensity,
    );
    assert(
      ring.innerRadiusPlanetRadii >= 1.2 && ring.innerRadiusPlanetRadii <= 1.5,
    );
    assert(ring.outerRadiusPlanetRadii > ring.innerRadiusPlanetRadii);
    assert(ring.outerRadiusPlanetRadii <= rocheRp + 1e-9);
    assert(ring.prominence === "faint" || ring.prominence === "bright");
  }
});

Deno.test("moonlets: count in band, orbits ordered between rings and innermost major", () => {
  for (let seed = 0; seed < 30; seed++) {
    const ms = drawMoonlets(new RNG(seed), 0.5, 2.3, 6.0, CFG);
    const c = CFG.moonGeneration.moonlets;
    assert(ms.length >= c.count.min && ms.length <= c.count.max);
    let prev = 2.3;
    for (const m of ms) {
      assertEquals(m.regime, "moonlet");
      assertEquals(m.retrograde, false);
      assert(m.radius >= c.radiusRe.min && m.radius <= c.radiusRe.max);
      assert(m.orbitPlanetRadii! > prev, "ordered");
      assert(m.orbitPlanetRadii! < 6.0, "inside innermost major");
      prev = m.orbitPlanetRadii!;
    }
  }
});

Deno.test("moonlets: no room → none", () => {
  assertEquals(drawMoonlets(new RNG(1), 0.5, 2.3, 2.4, CFG), []);
});

Deno.test("irregulars: bands, retrograde bias, Poisson scaling with Hill radius", () => {
  const irr = CFG.moonGeneration.irregular;
  let retro = 0;
  let total = 0;
  for (let seed = 0; seed < 200; seed++) {
    const ms = drawIrregulars(new RNG(seed), 0.345, 1, CFG);
    total += ms.length;
    for (const m of ms) {
      assertEquals(m.regime, "irregular");
      assert(m.radius >= irr.radiusRe.min && m.radius <= irr.radiusRe.max);
      assert(
        m.eccentricity >= irr.eccentricity.min &&
          m.eccentricity <= irr.eccentricity.max,
      );
      const band = m.retrograde
        ? irr.retrogradeHillRange
        : irr.progradeHillRange;
      assert(
        m.orbitHillFraction! >= band.min && m.orbitHillFraction! <= band.max,
        `hill frac ${m.orbitHillFraction} retro=${m.retrograde}`,
      );
      if (m.retrograde) retro++;
    }
  }
  // mean 10 × min(1, 0.345/0.3) = 10
  assert(total / 200 > 8 && total / 200 < 12, `mean ${total / 200}`);
  assert(retro / total > 0.6 && retro / total < 0.85, `retro ${retro / total}`);
  // fTide 0 → none
  assertEquals(drawIrregulars(new RNG(1), 0.345, 0, CFG), []);
});

Deno.test("terrestrial: impact moon obeys mass ratio, placement, and only fires below 1.6 R⊕", () => {
  const always = resolveConfig({
    moonGeneration: { terrestrial: { impactProbability: 1 } },
  });
  const t = always.moonGeneration.terrestrial;
  // Earth-analog: radius 1, mass 1, Hill 0.01 AU
  for (let seed = 0; seed < 30; seed++) {
    const ms = drawTerrestrialMoons(
      new RNG(seed),
      { radius: 1, mass: 1 },
      0.01,
      1,
      always,
    );
    assertEquals(ms.length, 1);
    const m = ms[0];
    assertEquals(m.regime, "impact");
    assertEquals(m.retrograde, false);
    const ratio = m.mass / 1;
    assert(
      ratio >= t.impactMassRatio.min * 0.99 &&
        ratio <= t.impactMassRatio.max * 1.01,
      `ratio ${ratio}`,
    );
    assert(
      m.orbitPlanetRadii! >= t.impactPlanetRadii.min &&
        m.orbitPlanetRadii! <= t.impactPlanetRadii.max,
    );
    // 0.4 r_H cap: 0.4·0.01/(1·R_EARTH_IN_AU) ≈ 94 R_p — not binding here
    assert(m.eccentricity <= t.impactEccentricityMax);
  }
  // super-Earth at the cut: never an impact moon (Nakajima rule)
  const big = drawTerrestrialMoons(
    new RNG(1),
    { radius: 1.6, mass: 4 },
    0.01,
    1,
    always,
  );
  assert(big.every((m) => m.regime !== "impact"));
});

Deno.test("terrestrial: moonlet fallback band", () => {
  const cfgM = resolveConfig({
    moonGeneration: {
      terrestrial: { impactProbability: 0, moonletProbability: 1 },
    },
  });
  const t = cfgM.moonGeneration.terrestrial;
  const ms = drawTerrestrialMoons(
    new RNG(9),
    { radius: 1, mass: 1 },
    0.01,
    1,
    cfgM,
  );
  assert(ms.length >= 1 && ms.length <= 2);
  for (const m of ms) {
    assertEquals(m.regime, "moonlet");
    assert(
      m.radius >= t.moonletRadiusRe.min && m.radius <= t.moonletRadiusRe.max,
    );
    assert(
      m.orbitPlanetRadii! >= t.moonletPlanetRadii.min &&
        m.orbitPlanetRadii! <= t.moonletPlanetRadii.max,
    );
  }
});

Deno.test("dwarf: binary companion within mass-ratio and orbit bands, circumbinary moonlets outside it", () => {
  const cfgB = resolveConfig({
    moonGeneration: { dwarfBinary: { probability: 1 } },
  });
  const d = cfgB.moonGeneration.dwarfBinary;
  // Pluto-analog: radius 0.18, mass 0.0022, far-out Hill radius huge
  for (let seed = 0; seed < 30; seed++) {
    const ms = drawDwarfMoons(
      new RNG(seed),
      { radius: 0.18, mass: 0.0022 },
      0.05,
      cfgB,
    );
    const binary = ms.find((m) => m.regime === "binary")!;
    assert(binary, "expected a binary companion");
    const ratio = binary.mass / 0.0022;
    assert(
      ratio >= d.massRatio.min * 0.99 && ratio <= d.massRatio.max * 1.01,
      `ratio ${ratio}`,
    );
    assert(
      binary.orbitPlanetRadii! >= d.planetRadii.min &&
        binary.orbitPlanetRadii! <= d.planetRadii.max,
    );
    for (const m of ms.filter((x) => x.regime === "moonlet")) {
      assert(m.orbitPlanetRadii! > binary.orbitPlanetRadii!, "circumbinary");
    }
  }
});

Deno.test("assignMoonSystem: hard gate zeroes everything; asteroids/comets always empty", () => {
  const cfg = resolveConfig({});
  // hot Jupiter at 0.04 AU fails the hard gate → no moons, no rings
  const hot = assignMoonSystem(
    new RNG(1),
    {
      resolvedType: ObjectType.GasGiant,
      orbitAU: 0.04,
      radius: 11,
      density: 0.2,
      mass: 266,
    },
    1.0,
    2.7,
    cfg,
  );
  assertEquals(hot.moonSpecs, []);
  assertEquals(hot.rings, undefined);
  // asteroid: nothing, even far out
  const ast = assignMoonSystem(
    new RNG(1),
    {
      resolvedType: ObjectType.Asteroid,
      orbitAU: 3,
      radius: 0.01,
      density: 0.5,
      mass: 5e-7,
    },
    1.0,
    2.7,
    cfg,
  );
  assertEquals(ast.moonSpecs, []);
});

Deno.test("assignMoonSystem: cold gas giant gets rings + regulars + moonlets + irregulars", () => {
  const cfg = resolveConfig({ moonGeneration: { rings: { probability: 1 } } });
  const out = assignMoonSystem(
    new RNG(7),
    {
      resolvedType: ObjectType.GasGiant,
      orbitAU: 5.2,
      radius: 11,
      density: 0.24,
      mass: 319,
    },
    1.0,
    2.7,
    cfg,
  );
  assert(out.rings !== undefined);
  const regimes = new Set(out.moonSpecs.map((m) => m.regime));
  assert(regimes.has("regular"), "regulars expected");
  assert(out.moonSpecs.length >= 5, `total ${out.moonSpecs.length}`);
  // moonlets sit outside the ring outer edge
  for (const m of out.moonSpecs.filter((x) => x.regime === "moonlet")) {
    assert(m.orbitPlanetRadii! > out.rings!.outerRadiusPlanetRadii);
  }
});

Deno.test("assignMoonSystem: dwarf inside frost line gets nothing", () => {
  const cfg = resolveConfig({
    moonGeneration: { dwarfBinary: { probability: 1 } },
  });
  const out = assignMoonSystem(
    new RNG(1),
    {
      resolvedType: ObjectType.DwarfPlanet,
      orbitAU: 1.0,
      radius: 0.18,
      density: 0.4,
      mass: 0.0022,
    },
    1.0,
    2.7, // frost line beyond the orbit
    cfg,
  );
  assertEquals(out.moonSpecs, []);
});
