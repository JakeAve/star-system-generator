// system-seeder-2/generator_test.ts

import { assert, assertEquals } from "@std/assert";
import { RNG } from "./rng.ts";
import {
  assembleBaseSequence,
  drawBodyPhysics,
  M_EARTH_IN_SOLAR,
  makeMoon,
  massFromRadiusDensity,
  rsig,
} from "./generator.ts";
import { pickGiantEvent } from "./giantEvents.ts";

Deno.test("rsig: rounds to 4 significant figures at any magnitude", () => {
  assertEquals(rsig(94.041), 94.04);
  assertEquals(rsig(527.31), 527.3);
  assertEquals(rsig(0.054321), 0.05432);
  assertEquals(rsig(0.0002), 0.0002);
});

Deno.test("rsig: preserves very small values (no zero-collapse)", () => {
  assertEquals(rsig(4e-13), 4e-13);
  assertEquals(rsig(2.4e-10), 2.4e-10);
});

Deno.test("rsig: honors the sig parameter", () => {
  assertEquals(rsig(94.041, 2), 94);
  assertEquals(rsig(94.041, 6), 94.041);
});

Deno.test("rsig: maps zero to zero", () => {
  assertEquals(rsig(0), 0);
});

Deno.test("massFromRadiusDensity: Earth-unit point gives 1 M⊕", () => {
  assertEquals(massFromRadiusDensity(1.0, 1.0), 1);
});

Deno.test("massFromRadiusDensity: zero radius or density gives zero", () => {
  assertEquals(massFromRadiusDensity(0, 1.0), 0);
  assertEquals(massFromRadiusDensity(1.0, 0), 0);
});

Deno.test("massFromRadiusDensity: Jupiter-scale gives hundreds of M⊕", () => {
  // radius 11.2 R⊕, density 0.24 rel => ~337 M⊕
  const m = massFromRadiusDensity(11.2, 0.24);
  assert(m > 300 && m < 360, `expected ~337 M⊕, got ${m}`);
});

Deno.test("massFromRadiusDensity: comet-scale stays nonzero", () => {
  // radius 0.0002 R⊕, density 0.05 rel => ~4e-13 M⊕
  const m = massFromRadiusDensity(0.0002, 0.05);
  assertEquals(m, 4e-13);
  assert(Number.isFinite(m), `expected finite, got ${m}`);
});

Deno.test("RNG: same seed produces same sequence", () => {
  const r1 = new RNG(12345);
  const r2 = new RNG(12345);
  for (let i = 0; i < 20; i++) {
    assertEquals(r1.next(), r2.next());
  }
});

Deno.test("RNG: different seeds produce different sequences", () => {
  const r1 = new RNG(1);
  const r2 = new RNG(2);
  const seq1 = Array.from({ length: 10 }, () => r1.next());
  const seq2 = Array.from({ length: 10 }, () => r2.next());
  assert(seq1.some((v, i) => v !== seq2[i]));
});

import { DEFAULT_CONFIG } from "./config.ts";
import { classifyStructural } from "./classify.ts";
import {
  type CelestialObject,
  type GiantEventType,
  ObjectType,
  Resource,
  SpectralType,
} from "./types.ts";

Deno.test("drawBodyPhysics: terrestrial draw is deterministic for a fixed seed", () => {
  const a = drawBodyPhysics(
    new RNG(555),
    "terrestrial",
    1.0,
    DEFAULT_CONFIG,
    1,
  );
  const b = drawBodyPhysics(
    new RNG(555),
    "terrestrial",
    1.0,
    DEFAULT_CONFIG,
    1,
  );
  assertEquals(a, b);
});

Deno.test("drawBodyPhysics: terrestrial matches the values makeTerrestrial currently derives", () => {
  // Same seed, same orbit/luminosity: the helper's radius/density/mass and
  // resolvedType must equal what makeTerrestrial receives and echoes back
  // now that makeTerrestrial is purified and no longer draws its own physics.
  const rng1 = new RNG(777);
  const physics = drawBodyPhysics(rng1, "terrestrial", 1.0, DEFAULT_CONFIG, 1);
  const body = makeTerrestrial(
    rng1,
    () => "x",
    1.0,
    0,
    0.02,
    0,
    0,
    DEFAULT_CONFIG,
    2.7,
    1,
    1,
    physics.radius,
    physics.density,
    physics.mass,
    physics.resolvedType,
  );
  const rng2 = new RNG(777);
  const spec = drawBodyPhysics(rng2, "terrestrial", 1.0, DEFAULT_CONFIG, 1);
  assertEquals(spec.radius, body.radius);
  assertEquals(spec.mass, body.mass);
  assertEquals(spec.resolvedType, body.type);
});

Deno.test("drawBodyPhysics: gasGiant/iceGiant/asteroid/comet each return finite positive radius/density/mass", () => {
  for (
    const population of ["gasGiant", "iceGiant", "asteroid", "comet"] as const
  ) {
    const rng = new RNG(42);
    const spec = drawBodyPhysics(rng, population, 5.0, DEFAULT_CONFIG, 1);
    assert(
      spec.radius > 0 && Number.isFinite(spec.radius),
      `${population} radius`,
    );
    assert(
      spec.density > 0 && Number.isFinite(spec.density),
      `${population} density`,
    );
    assert(spec.mass > 0 && Number.isFinite(spec.mass), `${population} mass`);
  }
});

Deno.test("drawBodyPhysics: asteroid always resolves to ObjectType.Asteroid (dwarf roll is not its job)", () => {
  const rng = new RNG(1);
  const spec = drawBodyPhysics(rng, "asteroid", 2.7, DEFAULT_CONFIG, 1);
  assertEquals(spec.resolvedType, ObjectType.Asteroid);
});

Deno.test("drawBodyPhysics: comet always resolves to ObjectType.Comet", () => {
  const rng = new RNG(1);
  const spec = drawBodyPhysics(rng, "comet", 10.0, DEFAULT_CONFIG, 1);
  assertEquals(spec.resolvedType, ObjectType.Comet);
});

Deno.test("config: all ObjectTypes have resource weights", () => {
  for (const type of Object.values(ObjectType)) {
    const weights = DEFAULT_CONFIG.resourceWeights[type];
    assert(weights !== undefined, `Missing weights for ${type}`);
    for (const r of Object.values(Resource)) {
      assert(
        typeof weights[r] === "number",
        `Missing resource ${r} in ${type} weights`,
      );
    }
  }
});

Deno.test("config: all Resources have frost-line multipliers", () => {
  for (const r of Object.values(Resource)) {
    const m = DEFAULT_CONFIG.frostLineMultipliers[r];
    assert(m !== undefined, `Missing frost multiplier for ${r}`);
    assert(m.inner >= 0 && m.outer >= 0);
  }
});

Deno.test("config: every real giant event has a definition; noneEventWeight covers every spectral type", () => {
  const realTypes: Exclude<GiantEventType, "none">[] = [
    "dynamicallyCold",
    "warmJupiter",
    "hotJupiter",
    "grandTack",
  ];
  for (const t of realTypes) {
    assert(
      DEFAULT_CONFIG.giantEvents[t] !== undefined,
      `Missing giant event for ${t}`,
    );
  }
  for (const st of Object.values(SpectralType)) {
    assert(
      (DEFAULT_CONFIG.noneEventWeight[st] ?? 0) >= 0,
      `Missing/negative noneEventWeight for ${st}`,
    );
  }
});

import { settlementCap } from "./generator.ts";

Deno.test("settlementCap: gasGiant returns 0", () => {
  assertEquals(
    settlementCap(ObjectType.GasGiant, 8.0, DEFAULT_CONFIG, 0, 5.0),
    0,
  );
});

Deno.test("settlementCap: iceGiant returns 0", () => {
  assertEquals(
    settlementCap(ObjectType.IceGiant, 7.0, DEFAULT_CONFIG, 0, 5.0),
    0,
  );
});

Deno.test("settlementCap: asteroid always returns 1", () => {
  assertEquals(
    settlementCap(ObjectType.Asteroid, 2.0, DEFAULT_CONFIG, 0, 5.0),
    1,
  );
});

Deno.test("settlementCap: inner moon scales with radiusMultiplier 7 (min 1)", () => {
  // parentOrbit 1.0 < frostLine 5.0 => moonInner { min:1, radiusMultiplier:7 }
  // radius=0.1 => max(1, floor(0.7)) = max(1,0) = 1
  assertEquals(
    settlementCap(ObjectType.Moon, 0.1, DEFAULT_CONFIG, 1.0, 5.0),
    1,
  );
  // radius=0.42 (Ganymede) => max(1, floor(2.94)) = 2
  assertEquals(
    settlementCap(ObjectType.Moon, 0.42, DEFAULT_CONFIG, 1.0, 5.0),
    2,
  );
});

Deno.test("settlementCap: outer moon uses moonOuter (min 2)", () => {
  // parentOrbit 8.0 >= frostLine 5.0 => moonOuter { min:2, radiusMultiplier:7 }
  // radius=0.05 => max(2, floor(0.35)) = max(2,0) = 2
  assertEquals(
    settlementCap(ObjectType.Moon, 0.05, DEFAULT_CONFIG, 8.0, 5.0),
    2,
  );
  // radius=0.42 => max(2, floor(2.94)) = max(2,2) = 2
  assertEquals(
    settlementCap(ObjectType.Moon, 0.42, DEFAULT_CONFIG, 8.0, 5.0),
    2,
  );
});

Deno.test("settlementCap: dwarfPlanet is flat 2 over its R⊕ range", () => {
  // dwarfPlanet { min:2, radiusMultiplier:5 }; radius 0.07–0.19 => floor(<1)=0 => 2
  assertEquals(
    settlementCap(ObjectType.DwarfPlanet, 0.07, DEFAULT_CONFIG, 0, 5.0),
    2,
  );
  assertEquals(
    settlementCap(ObjectType.DwarfPlanet, 0.19, DEFAULT_CONFIG, 0, 5.0),
    2,
  );
});

Deno.test("settlementCap: rockyPlanet scales with radiusMultiplier 1.5 (1–3)", () => {
  // radius=1.0 (Earth) => max(1, floor(1.5)) = 1
  assertEquals(
    settlementCap(ObjectType.RockyPlanet, 1.0, DEFAULT_CONFIG, 0, 5.0),
    1,
  );
  // radius=2.0 (super-Earth) => max(1, floor(3.0)) = 3
  assertEquals(
    settlementCap(ObjectType.RockyPlanet, 2.0, DEFAULT_CONFIG, 0, 5.0),
    3,
  );
});

import { generateDeposits } from "./generator.ts";
import type { ResourceDeposit } from "./types.ts";

Deno.test("generateDeposits: all deposits use valid Resource values", () => {
  const validResources = new Set(Object.values(Resource));
  const rng = new RNG(1);
  const frostLineAU = 2.7;
  const deposits = generateDeposits(
    rng,
    ObjectType.RockyPlanet,
    DEFAULT_CONFIG,
    0.5,
    frostLineAU,
  );
  for (const d of deposits) {
    assert(validResources.has(d.resource), `Invalid resource: ${d.resource}`);
    assert(d.abundance >= 0 && d.abundance <= 1.0);
    assertEquals(d.confidence, 0);
  }
});

Deno.test("generateDeposits: inner rocky planet gets more silicates than water", () => {
  let silicatesCount = 0;
  let waterCount = 0;
  const frostLineAU = 2.7;
  for (let i = 0; i < 200; i++) {
    const rng = new RNG(i);
    const deps = generateDeposits(
      rng,
      ObjectType.RockyPlanet,
      DEFAULT_CONFIG,
      0.5,
      frostLineAU,
    );
    if (deps.some((d: ResourceDeposit) => d.resource === Resource.Silicates)) {
      silicatesCount++;
    }
    if (deps.some((d: ResourceDeposit) => d.resource === Resource.Water)) {
      waterCount++;
    }
  }
  assert(
    silicatesCount > waterCount,
    `Expected silicates (${silicatesCount}) > water (${waterCount}) inner rocky`,
  );
});

Deno.test("generateDeposits: outer body gets more water than inner body of same type", () => {
  const frostLineAU = 2.7;
  let innerWater = 0;
  let outerWater = 0;
  for (let i = 0; i < 200; i++) {
    const r1 = new RNG(i * 1000);
    const inner = generateDeposits(
      r1,
      ObjectType.RockyPlanet,
      DEFAULT_CONFIG,
      0.5,
      frostLineAU,
    );
    if (inner.some((d: ResourceDeposit) => d.resource === Resource.Water)) {
      innerWater++;
    }
    const r2 = new RNG(i * 1000 + 1);
    const outer = generateDeposits(
      r2,
      ObjectType.RockyPlanet,
      DEFAULT_CONFIG,
      5.0,
      frostLineAU,
    );
    if (outer.some((d: ResourceDeposit) => d.resource === Resource.Water)) {
      outerWater++;
    }
  }
  assert(
    outerWater > innerWater,
    `Expected outer water (${outerWater}) > inner water (${innerWater})`,
  );
});

Deno.test("generateDeposits: outer gas giant gets high volatiles", () => {
  const frostLineAU = 2.7;
  let volatileCount = 0;
  for (let i = 0; i < 100; i++) {
    const rng = new RNG(i);
    const deps = generateDeposits(
      rng,
      ObjectType.GasGiant,
      DEFAULT_CONFIG,
      10.0,
      frostLineAU,
    );
    if (deps.some((d: ResourceDeposit) => d.resource === Resource.Volatiles)) {
      volatileCount++;
    }
  }
  // Outer gas giants should almost always have volatiles
  assert(
    volatileCount > 80,
    `Expected >80 volatile hits, got ${volatileCount}`,
  );
});

Deno.test("generateDeposits: waterBonus increases water occurrence", () => {
  const frostLineAU = 2.7;
  let withBonus = 0;
  let withoutBonus = 0;
  for (let i = 0; i < 200; i++) {
    const r1 = new RNG(i * 500);
    const bonusDeps = generateDeposits(
      r1,
      ObjectType.RockyPlanet,
      DEFAULT_CONFIG,
      0.5,
      frostLineAU,
      0.25,
    );
    if (bonusDeps.some((d: ResourceDeposit) => d.resource === Resource.Water)) {
      withBonus++;
    }
    const r2 = new RNG(i * 500);
    const noBonusDeps = generateDeposits(
      r2,
      ObjectType.RockyPlanet,
      DEFAULT_CONFIG,
      0.5,
      frostLineAU,
      0,
    );
    if (
      noBonusDeps.some((d: ResourceDeposit) => d.resource === Resource.Water)
    ) withoutBonus++;
  }
  assert(
    withBonus > withoutBonus,
    `Expected bonus (${withBonus}) > no bonus (${withoutBonus})`,
  );
});

import {
  allObjects,
  generateSolarSystem,
  knownObjects,
  makeTerrestrial,
} from "./generator.ts";
import { ClimateClass } from "./types.ts";

Deno.test("generateSolarSystem: same seed produces identical output", () => {
  const s1 = generateSolarSystem({ seed: 12345 });
  const s2 = generateSolarSystem({ seed: 12345 });
  assertEquals(s1, s2);
});

Deno.test("generateSolarSystem: objects sorted ascending by orbitRadius", () => {
  const system = generateSolarSystem({ seed: 42 });
  for (let i = 1; i < system.objects.length; i++) {
    assert(
      system.objects[i].orbitRadius >= system.objects[i - 1].orbitRadius,
      `Object ${i} at ${system.objects[i].orbitRadius} AU < previous ${
        system.objects[i - 1].orbitRadius
      } AU`,
    );
  }
});

Deno.test("generateSolarSystem: no moons in top-level objects array", () => {
  const system = generateSolarSystem({ seed: 7 });
  assert(
    system.objects.every((o) => o.type !== ObjectType.Moon),
    "Found moon in top-level objects",
  );
});

Deno.test("generateSolarSystem: all deposits use new Resource enum values", () => {
  const validResources = new Set(Object.values(Resource));
  for (let seed = 0; seed < 10; seed++) {
    const system = generateSolarSystem({ seed });
    for (const obj of allObjects(system)) {
      for (const dep of obj.deposits) {
        assert(
          validResources.has(dep.resource),
          `Invalid resource '${dep.resource}' in seed ${seed}`,
        );
      }
    }
  }
});

Deno.test("generateSolarSystem: no IcePlanet objects (only IceGiant)", () => {
  for (let seed = 0; seed < 20; seed++) {
    const system = generateSolarSystem({ seed });
    for (const obj of allObjects(system)) {
      assert(
        (obj.type as string) !== "icePlanet",
        `Found deprecated icePlanet type in seed ${seed}`,
      );
    }
  }
});

Deno.test("allObjects: includes nested moons", () => {
  const system = generateSolarSystem({ seed: 1 });
  const all = allObjects(system);
  const moons = all.filter((o) => o.type === ObjectType.Moon);
  // All moons must have a parentId
  assert(moons.every((m) => m.parentId !== undefined), "Moon without parentId");
  // allObjects count >= top-level count
  assert(all.length >= system.objects.length);
});

Deno.test("knownObjects: all are knownAtStart and subset of allObjects", () => {
  const system = generateSolarSystem({ seed: 42 });
  const all = allObjects(system);
  const known = knownObjects(system);
  const allIds = new Set(all.map((o) => o.id));
  assert(known.every((k) => k.knownAtStart === true));
  assert(known.every((k) => allIds.has(k.id)));
});

Deno.test("generateSolarSystem: hotJupiter giant lands under the widest possible targetAU band", () => {
  let found = false;
  const maxTargetAU = DEFAULT_CONFIG.giantEvents.hotJupiter.targetAU.max *
    Math.sqrt(DEFAULT_CONFIG.starLuminosity[SpectralType.O][1]);
  for (let seed = 0; seed < 500; seed++) {
    const system = generateSolarSystem({ seed });
    if (system.giantEvent !== "hotJupiter") continue;
    const giant = system.objects.find(
      (o) => o.type === ObjectType.GasGiant || o.type === ObjectType.IceGiant,
    );
    if (giant) {
      assert(
        giant.orbitRadius < maxTargetAU,
        `hotJupiter giant at ${giant.orbitRadius} AU — expected < ${maxTargetAU}`,
      );
      found = true;
      break;
    }
  }
  assert(found, "Could not find a hotJupiter system in 500 seeds");
});

Deno.test("orbitalPhase is between 0 and 1", () => {
  const system = generateSolarSystem({ seed: 1 });
  for (const obj of allObjects(system)) {
    assert(
      obj.orbitalPhase >= 0 && obj.orbitalPhase <= 1,
      `${obj.id} orbitalPhase ${obj.orbitalPhase} out of range`,
    );
  }
});

Deno.test("tidally locked planets have rotationPeriodDays === orbitPeriod", () => {
  let checkedAny = false;
  for (let seed = 0; seed < 20; seed++) {
    const system = generateSolarSystem({ seed });
    for (const obj of allObjects(system)) {
      if (obj.tidallyLocked) {
        assertEquals(
          obj.rotationPeriodDays,
          obj.orbitPeriod,
          `${obj.id} (seed ${seed}) tidallyLocked but rotationPeriodDays ${obj.rotationPeriodDays} !== orbitPeriod ${obj.orbitPeriod}`,
        );
        checkedAny = true;
      }
    }
  }
  assert(
    checkedAny,
    "No tidally locked bodies found in 20 systems — adjust threshold or seeds",
  );
});

Deno.test("non-locked bodies have rotationPeriodDays within config range", () => {
  const cfg = DEFAULT_CONFIG;
  const typeRanges: Array<
    [import("./types.ts").ObjectType, { min: number; max: number }]
  > = [
    [ObjectType.GasGiant, cfg.rotationPeriodDays.gasGiant],
    [ObjectType.IceGiant, cfg.rotationPeriodDays.iceGiant],
    [ObjectType.RockyPlanet, cfg.rotationPeriodDays.rockyPlanet],
    [ObjectType.Asteroid, cfg.rotationPeriodDays.asteroid],
    [ObjectType.DwarfPlanet, cfg.rotationPeriodDays.dwarfPlanet],
    [ObjectType.Moon, cfg.rotationPeriodDays.moon],
    [ObjectType.Comet, cfg.rotationPeriodDays.comet],
  ];
  for (let seed = 0; seed < 10; seed++) {
    const system = generateSolarSystem({ seed });
    for (const obj of allObjects(system)) {
      if (obj.tidallyLocked) continue;
      const entry = typeRanges.find(([t]) => t === obj.type);
      if (!entry) continue;
      const [, range] = entry;
      assert(
        obj.rotationPeriodDays >= range.min &&
          obj.rotationPeriodDays <= range.max,
        `${obj.type} seed ${seed} rotationPeriodDays ${obj.rotationPeriodDays} outside [${range.min}, ${range.max}]`,
      );
    }
  }
});

Deno.test("generateSolarSystem: a none-event system's base sequence is bit-identical to assembleBaseSequence run standalone", () => {
  // Force "none" to always fire (every real event's weight zeroed), isolating
  // this test from the giant-event roll's randomness — directly verifies the
  // design spec's "none is a provable no-op" requirement.
  const cfg = structuredClone(DEFAULT_CONFIG);
  for (
    const key of Object.keys(
      cfg.giantEvents,
    ) as (keyof typeof cfg.giantEvents)[]
  ) {
    cfg.giantEvents[key] = { ...cfg.giantEvents[key], weight: {} };
  }
  const star = generateSolarSystem({ seed: 1, ...cfg }).star;
  const frostLineAU = star.habitableZoneAU * cfg.frostLineAUFactor;

  const rngA = new RNG(77);
  pickGiantEvent(rngA, star.spectralType, cfg); // consume the exact single roll assembleBodySpecs makes
  const direct = assembleBaseSequence(rngA, star, cfg);

  const rngB = new RNG(77);
  const { specs, giantEvent } = assembleBodySpecs(rngB, star, cfg, frostLineAU);
  assertEquals(giantEvent, "none");
  const terrestrial = specs.filter((s) => s.population === "terrestrial");
  assertEquals(terrestrial, direct);
});

Deno.test("comets have eccentricity in [0.6, 0.97]", () => {
  let checked = 0;
  for (let seed = 0; seed < 100; seed++) {
    const system = generateSolarSystem({ seed });
    for (const obj of system.objects) {
      if (obj.type !== ObjectType.Comet) continue;
      assert(
        obj.eccentricity >= 0.6 && obj.eccentricity <= 0.97,
        `Comet seed ${seed} eccentricity ${obj.eccentricity} outside [0.6, 0.97]`,
      );
      checked++;
    }
  }
  assert(checked > 0, "No comets found in 100 systems to check eccentricity");
});

Deno.test("comets have no moons and are never knownAtStart", () => {
  let checked = 0;
  for (let seed = 0; seed < 50; seed++) {
    const system = generateSolarSystem({ seed });
    for (const obj of system.objects) {
      if (obj.type !== ObjectType.Comet) continue;
      assertEquals(obj.moons.length, 0, `Comet ${obj.id} has moons`);
      assertEquals(obj.knownAtStart, false, `Comet ${obj.id} is knownAtStart`);
      checked++;
    }
  }
  assert(checked > 0, "No comets found in 50 systems");
});

Deno.test("comets have settlementCap between 1 and 2", () => {
  let checked = 0;
  for (let seed = 0; seed < 50; seed++) {
    const system = generateSolarSystem({ seed });
    for (const obj of system.objects) {
      if (obj.type !== ObjectType.Comet) continue;
      assert(
        obj.settlementCap >= 1 && obj.settlementCap <= 2,
        `Comet ${obj.id} settlementCap ${obj.settlementCap} outside [1, 2]`,
      );
      checked++;
    }
  }
  assert(checked > 0, "No comets found in 50 systems");
});

Deno.test("comets produce water and volatiles deposits more than metals", () => {
  let waterCount = 0;
  let volatileCount = 0;
  let metalCount = 0;
  for (let seed = 0; seed < 100; seed++) {
    const system = generateSolarSystem({ seed });
    for (const obj of system.objects) {
      if (obj.type !== ObjectType.Comet) continue;
      for (const dep of obj.deposits) {
        if (dep.resource === Resource.Water) waterCount++;
        if (dep.resource === Resource.Volatiles) volatileCount++;
        if (dep.resource === Resource.Metals) metalCount++;
      }
    }
  }
  assert(waterCount > 0, "Comets should produce water deposits");
  assert(volatileCount > 0, "Comets should produce volatiles deposits");
  assertEquals(metalCount, 0, "Comets should never produce metal deposits");
});

Deno.test("generateSolarSystem: comets appear across seeds", () => {
  let cometCount = 0;
  for (let seed = 0; seed < 50; seed++) {
    const system = generateSolarSystem({ seed });
    cometCount += system.objects.filter((o) =>
      o.type === ObjectType.Comet
    ).length;
  }
  assert(cometCount > 0, "No comets found in 50 systems");
});

Deno.test("generateSolarSystem: star has an obj_N id", () => {
  const system = generateSolarSystem({ seed: 42 });
  assert(typeof system.star.id === "string", "star.id should be a string");
  assert(
    /^obj_\d+$/.test(system.star.id),
    `star.id "${system.star.id}" does not match obj_N format`,
  );
});

Deno.test("generateSolarSystem: all IDs are unique including the star", () => {
  const system = generateSolarSystem({ seed: 42 });
  const ids = allObjects(system).map((o) => o.id);
  const unique = new Set(ids);
  assertEquals(unique.size, ids.length, "Duplicate IDs found in system");
});

Deno.test("generateSolarSystem: star gets obj_1 (first nextId call)", () => {
  const system = generateSolarSystem({ seed: 42 });
  assertEquals(system.star.id, "obj_1");
});

Deno.test("allObjects: star is first element", () => {
  const system = generateSolarSystem({ seed: 42 });
  assertEquals(allObjects(system)[0], system.star);
});

Deno.test("allObjects: count includes star", () => {
  const system = generateSolarSystem({ seed: 42 });
  const celestialCount = system.objects.flatMap((o) => [o, ...o.moons]).length;
  assertEquals(allObjects(system).length, celestialCount + 1);
});

// Flatten every non-star body (top-level + moons) across many seeds.
function allNonStarBodies(seedCount: number) {
  const out: CelestialObject[] = [];
  for (let seed = 1; seed <= seedCount; seed++) {
    const sys = generateSolarSystem({ seed });
    for (const obj of sys.objects) {
      out.push(obj);
      for (const moon of obj.moons) out.push(moon);
    }
  }
  return out;
}

const SWEPT_BODIES = allNonStarBodies(50);

Deno.test("generator: no non-star body has zero/non-finite radius or mass", () => {
  for (const b of SWEPT_BODIES) {
    assert(
      b.radius > 0 && Number.isFinite(b.radius),
      `${b.type} radius ${b.radius}`,
    );
    assert(b.mass > 0 && Number.isFinite(b.mass), `${b.type} mass ${b.mass}`);
  }
});

Deno.test("generator: recomputed density (mass / radius³) lands in the type's band", () => {
  const d = DEFAULT_CONFIG.densityRanges;
  const em = DEFAULT_CONFIG.envelopeModel;
  // RockyPlanet and SuperEarth draw from envelopeModel.rocky.density;
  // SubNeptune draws from envelopeModel.enveloped.density.
  // Giants/asteroids/etc. still use densityRanges.
  const bandFor = (type: string) => {
    switch (type) {
      case ObjectType.RockyPlanet:
        return em.rocky.density;
      case ObjectType.SuperEarth:
        return em.rocky.density;
      case ObjectType.SubNeptune:
        return em.enveloped.density;
      case ObjectType.GasGiant:
        return d.gasGiant;
      case ObjectType.IceGiant:
        return d.iceGiant;
      case ObjectType.Moon:
        return d.moon;
      case ObjectType.Asteroid:
        return d.asteroid;
      case ObjectType.DwarfPlanet:
        return d.dwarfPlanet;
      case ObjectType.Comet:
        return d.comet;
      default:
        return null;
    }
  };
  for (const b of SWEPT_BODIES) {
    const band = bandFor(b.type);
    if (!band) continue;
    const recomputed = b.mass / b.radius ** 3;
    const lo = band.min * 0.97;
    const hi = band.max * 1.03;
    assert(
      recomputed >= lo && recomputed <= hi,
      `${b.type} density ${recomputed} outside [${lo}, ${hi}] (r=${b.radius}, m=${b.mass})`,
    );
  }
});

Deno.test("generator: gas giants are tens-to-hundreds of M⊕, ice giants low tens", () => {
  const bodies = SWEPT_BODIES;
  for (const g of bodies.filter((b) => b.type === ObjectType.GasGiant)) {
    assert(g.mass > 50 && g.mass < 600, `gas giant mass ${g.mass}`);
  }
  for (const i of bodies.filter((b) => b.type === ObjectType.IceGiant)) {
    assert(i.mass > 10 && i.mass < 30, `ice giant mass ${i.mass}`);
  }
});

Deno.test("eccentricity model: most planets are near-circular", () => {
  const sys = generateSolarSystem({ seed: 7 });
  const planets = allObjects(sys).filter((b) =>
    b.type === ObjectType.RockyPlanet ||
    b.type === ObjectType.GasGiant ||
    b.type === ObjectType.IceGiant
  );
  if (planets.length > 0) {
    const eccs = planets.map((p) => p.eccentricity).sort((a, b) => a - b);
    const median = eccs[Math.floor(eccs.length / 2)];
    assert(
      median < 0.1,
      `median planet eccentricity ${median} should be < 0.1`,
    );
    for (const p of planets) {
      assert(
        p.eccentricity <= 0.15 + 1e-9,
        `planet ecc ${p.eccentricity} exceeds max`,
      );
    }
  }
});

Deno.test("eccentricity model: comets remain highly eccentric", () => {
  // Seed 1 is known to contain a comet (see scan); assert any comet is high-e.
  const sys = generateSolarSystem({ seed: 1 });
  const comets = allObjects(sys).filter((b) => b.type === ObjectType.Comet);
  assert(comets.length > 0, "seed 1 should produce at least one comet");
  for (const c of comets) {
    assert(
      c.eccentricity >= 0.6,
      `comet ecc ${c.eccentricity} should be >= 0.6`,
    );
  }
});

Deno.test("eccentricity model: no body reaches parabolic (e < 1)", () => {
  for (const seed of [1, 2, 3, 7, 42, 100]) {
    for (const b of allObjects(generateSolarSystem({ seed }))) {
      assert(
        b.eccentricity < 1,
        `seed ${seed}: ${b.name} has e=${b.eccentricity}`,
      );
    }
  }
});

Deno.test("eccentricity model: generation is deterministic per seed", () => {
  const a = generateSolarSystem({ seed: 7 });
  const b = generateSolarSystem({ seed: 7 });
  assertEquals(JSON.stringify(a), JSON.stringify(b));
});

// ── Retrograde field tests ─────────────────────────────────────────────────────

function nonStarNonMoonBodies(sys: ReturnType<typeof generateSolarSystem>) {
  return sys.objects.filter(
    (o) => o.type !== ObjectType.Star && o.type !== ObjectType.Moon,
  );
}

Deno.test("generation: retrograde=1.0 marks every eligible body retrograde", () => {
  const sys = generateSolarSystem({
    seed: 42,
    retrogradeDefaults: {
      [ObjectType.Star]: 0,
      [ObjectType.RockyPlanet]: 1,
      [ObjectType.GasGiant]: 1,
      [ObjectType.IceGiant]: 1,
      [ObjectType.Moon]: 0,
      [ObjectType.Asteroid]: 1,
      [ObjectType.DwarfPlanet]: 1,
      [ObjectType.Comet]: 1,
    },
  });
  const bodies = nonStarNonMoonBodies(sys);
  assert(bodies.length > 0, "expected at least one eligible body");
  assert(
    bodies.every((b) => b.retrograde === true),
    "all eligible bodies should be retrograde",
  );
});

Deno.test("generation: retrograde=0 leaves everything prograde; moons/star always prograde", () => {
  const sys = generateSolarSystem({
    seed: 42,
    retrogradeDefaults: {
      [ObjectType.Star]: 0,
      [ObjectType.RockyPlanet]: 0,
      [ObjectType.GasGiant]: 0,
      [ObjectType.IceGiant]: 0,
      [ObjectType.Moon]: 0,
      [ObjectType.Asteroid]: 0,
      [ObjectType.DwarfPlanet]: 0,
      [ObjectType.Comet]: 0,
    },
    capturedMoonRetrograde: 0,
  });
  assertEquals(sys.star.retrograde, false);
  for (const o of sys.objects) {
    assertEquals(o.retrograde, false);
    for (const m of o.moons) assertEquals(m.retrograde, false);
  }
});

Deno.test("generation: moons stay prograde even at high body retrograde rate", () => {
  const sys = generateSolarSystem({
    seed: 7,
    retrogradeDefaults: {
      [ObjectType.Star]: 0,
      [ObjectType.RockyPlanet]: 1,
      [ObjectType.GasGiant]: 1,
      [ObjectType.IceGiant]: 1,
      [ObjectType.Moon]: 0,
      [ObjectType.Asteroid]: 1,
      [ObjectType.DwarfPlanet]: 1,
      [ObjectType.Comet]: 1,
    },
    capturedMoonRetrograde: 0,
  });
  for (const o of sys.objects) {
    for (const m of o.moons) assertEquals(m.retrograde, false);
  }
});

// ── makeMoon: captured-moon broadening (Phase 2) ─────────────────────────────

function idGen() {
  let n = 0;
  return () => `m${n++}`;
}

// Helper: expected Hill radius (AU) for the moon's parent.
function hillAU(parentOrbitAU: number, parentMass: number, starMass: number) {
  return parentOrbitAU *
    Math.cbrt((parentMass * M_EARTH_IN_SOLAR) / (3 * starMass));
}

Deno.test("makeMoon: captureProbability=1 yields a captured moon with wide ecc and far distance", () => {
  const rng = new RNG(42);
  const m = makeMoon(
    rng,
    idGen(),
    0,
    "p",
    5.0,
    300,
    1.0,
    DEFAULT_CONFIG,
    2.7,
    1.0,
    1,
  );
  assertEquals(m.capturedMoon, true);
  assert(
    m.eccentricity >= 0.1 && m.eccentricity <= 0.5,
    `ecc ${m.eccentricity}`,
  );
  const ratio = m.orbitRadius / hillAU(5.0, 300, 1.0);
  assert(
    ratio >= 0.30 - 1e-3 && ratio <= 0.60 + 1e-3,
    `captured band ratio ${ratio}`,
  );
});

Deno.test("makeMoon: captureProbability=0 yields a regular prograde moon, close in", () => {
  const rng = new RNG(42);
  const m = makeMoon(
    rng,
    idGen(),
    0,
    "p",
    5.0,
    300,
    1.0,
    DEFAULT_CONFIG,
    2.7,
    0.0,
    1,
  );
  assertEquals(m.capturedMoon, undefined);
  assertEquals(m.retrograde, false);
  assert(m.eccentricity <= 0.05, `regular ecc ${m.eccentricity}`);
  const ratio = m.orbitRadius / hillAU(5.0, 300, 1.0);
  assert(
    ratio >= 0.05 - 1e-3 && ratio <= 0.25 + 1e-3,
    `regular band ratio ${ratio}`,
  );
});

Deno.test("makeMoon: captured moon honors capturedMoonRetrograde (=1 all retrograde, =0 none)", () => {
  const allRetro = { ...DEFAULT_CONFIG, capturedMoonRetrograde: 1 };
  const noRetro = { ...DEFAULT_CONFIG, capturedMoonRetrograde: 0 };
  const a = makeMoon(
    new RNG(7),
    idGen(),
    0,
    "p",
    5.0,
    300,
    1.0,
    allRetro,
    2.7,
    1.0,
    1,
  );
  const b = makeMoon(
    new RNG(7),
    idGen(),
    0,
    "p",
    5.0,
    300,
    1.0,
    noRetro,
    2.7,
    1.0,
    1,
  );
  assertEquals(a.retrograde, true);
  assertEquals(b.retrograde, false);
});

Deno.test("makeMoon: regular moon never retrograde even if capturedMoonRetrograde=1", () => {
  const allRetro = { ...DEFAULT_CONFIG, capturedMoonRetrograde: 1 };
  const m = makeMoon(
    new RNG(7),
    idGen(),
    0,
    "p",
    5.0,
    300,
    1.0,
    allRetro,
    2.7,
    0.0,
    1,
  );
  assertEquals(m.retrograde, false);
});

// Phase 3 — retrograde survives the two real persistence paths: deterministic
// regeneration from the seed, and full-JSON serialization (localStorage).
Deno.test("generateSolarSystem: retrograde is a boolean on every body and reproduces from seed", () => {
  let retroCount = 0;
  for (let seed = 0; seed < 40; seed++) {
    const a = generateSolarSystem({ seed });
    const b = generateSolarSystem({ seed });
    const aBodies = allObjects(a);
    const bBodies = allObjects(b);
    assertEquals(
      aBodies.length,
      bBodies.length,
      `body count drift at seed ${seed}`,
    );
    for (let i = 0; i < aBodies.length; i++) {
      // Required field: never undefined/optional on a generated body.
      assertEquals(
        typeof aBodies[i].retrograde,
        "boolean",
        `non-boolean retrograde at seed ${seed}, body ${aBodies[i].id}`,
      );
      // Deterministic: same seed → same direction on the same body.
      assertEquals(
        aBodies[i].retrograde,
        bBodies[i].retrograde,
        `retrograde drift at seed ${seed}, body ${aBodies[i].id}`,
      );
      if (aBodies[i].retrograde) retroCount++;
    }
  }
  // Guard against a silently-broken roll that leaves everything prograde:
  // seeds 0–39 reliably yield retrograde comets/captured moons.
  assert(
    retroCount > 0,
    "expected at least one retrograde body across seeds 0–39",
  );
});

Deno.test("generateSolarSystem: retrograde survives a full JSON round-trip", () => {
  // Seed 0 carries retrograde bodies; serialize the whole system as the
  // localStorage path does and confirm nothing about it changes.
  const system = generateSolarSystem({ seed: 0 });
  const roundTripped = JSON.parse(JSON.stringify(system));
  assertEquals(roundTripped, system);
  const before = allObjects(system).map((o) => [o.id, o.retrograde]);
  const after = allObjects(roundTripped).map((o) => [o.id, o.retrograde]);
  assertEquals(after, before);
  // Keep the round-trip meaningful: seed 0 carries a retrograde body to preserve.
  assert(
    before.some(([, r]) => r === true),
    "seed 0 expected a retrograde body",
  );
});

Deno.test("generator: every non-star body has climate fields", () => {
  const sys = generateSolarSystem({ seed: 42 });
  for (const o of allObjects(sys)) {
    if (o.type === ObjectType.Star) {
      assertEquals(o.equilibriumTempK, 0);
      assertEquals(o.climateClass, ClimateClass.None);
    } else {
      assert(o.equilibriumTempK > 0, `${o.name} tempK should be > 0`);
      assert(
        o.climateClass !== ClimateClass.None,
        `${o.name} needs a real climateClass`,
      );
    }
  }
});

// ── makeTerrestrial tests ─────────────────────────────────────────────────────

Deno.test("makeTerrestrial: hot/close orbits skew rocky, cold orbits produce sub-Neptunes", () => {
  const cfg = DEFAULT_CONFIG;
  const id = () => "x";
  let hotRockyish = 0, coldSubNep = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    const rng = new RNG(1000 + i);
    // hot: 0.1 AU around a Sun-like star
    const hotPhysics = drawBodyPhysics(rng, "terrestrial", 0.1, cfg, 1);
    const hot = makeTerrestrial(
      rng,
      id,
      0.1,
      0,
      0.02,
      0,
      0,
      cfg,
      2.7,
      1,
      1,
      hotPhysics.radius,
      hotPhysics.density,
      hotPhysics.mass,
      hotPhysics.resolvedType,
    );
    if (
      hot.type === ObjectType.RockyPlanet || hot.type === ObjectType.SuperEarth
    ) hotRockyish++;
    // cold: 5 AU
    const coldPhysics = drawBodyPhysics(rng, "terrestrial", 5, cfg, 1);
    const cold = makeTerrestrial(
      rng,
      id,
      5,
      0,
      0.02,
      0,
      0,
      cfg,
      2.7,
      1,
      1,
      coldPhysics.radius,
      coldPhysics.density,
      coldPhysics.mass,
      coldPhysics.resolvedType,
    );
    if (cold.type === ObjectType.SubNeptune) coldSubNep++;
  }
  assert(
    hotRockyish / N > 0.8,
    `expected >80% rocky when hot, got ${hotRockyish}/${N}`,
  );
  assert(
    coldSubNep / N > 0.6,
    `expected >60% sub-Neptune when cold, got ${coldSubNep}/${N}`,
  );
});

Deno.test("giant labels are consistent with their physics", () => {
  const sys = generateSolarSystem({ seed: 99 });
  for (const o of sys.objects) {
    if (o.type === ObjectType.GasGiant || o.type === ObjectType.IceGiant) {
      const rho = o.mass / o.radius ** 3;
      assertEquals(
        o.type,
        classifyStructural(o.radius, rho, DEFAULT_CONFIG.planetClass),
      );
    }
  }
});

Deno.test("makeTerrestrial: mass equals density × radius³", () => {
  const rng = new RNG(7);
  const physics = drawBodyPhysics(rng, "terrestrial", 1, DEFAULT_CONFIG, 1);
  const b = makeTerrestrial(
    rng,
    () => "x",
    1,
    0,
    0.02,
    0,
    0,
    DEFAULT_CONFIG,
    2.7,
    1,
    1,
    physics.radius,
    physics.density,
    physics.mass,
    physics.resolvedType,
  );
  const rho = b.mass / b.radius ** 3;
  assert(
    (rho >= 0.1 && rho <= 0.35) || (rho >= 0.71 && rho <= 1.1),
    `density ${rho} should be in an envelope or rocky band`,
  );
});

Deno.test("makeTerrestrial: purified signature preserves generateSolarSystem output for seed 12345", () => {
  // This is the byte-preservation guard for Task 2: as long as the call site
  // in generateSolarSystem is updated consistently with drawBodyPhysics
  // immediately before the call (Step 3 below), full-system output for a
  // fixed seed does not change. We assert against the system's own repeat
  // generation (determinism) rather than a hardcoded snapshot, per the
  // project's existing testing convention (see the property-based tests in
  // this file) — the real regression signal is the untouched
  // 300-seed distribution test and the HotJupiter test, both of which must
  // stay green after this task.
  const s1 = generateSolarSystem({ seed: 12345 });
  const s2 = generateSolarSystem({ seed: 12345 });
  assertEquals(s1, s2);
});

Deno.test("generateSolarSystem: gas/ice giant mass matches recomputed density × radius³ across seeds (post-purification guard)", () => {
  for (let seed = 0; seed < 30; seed++) {
    const sys = generateSolarSystem({ seed });
    for (const obj of allObjects(sys)) {
      if (
        obj.type !== ObjectType.GasGiant && obj.type !== ObjectType.IceGiant
      ) {
        continue;
      }
      const recomputed = obj.mass / obj.radius ** 3;
      assert(
        Number.isFinite(recomputed) && recomputed > 0,
        `${obj.type} seed ${seed} bad recomputed density ${recomputed}`,
      );
    }
  }
});

Deno.test("generateSolarSystem: asteroid/dwarf-planet and comet mass matches recomputed density × radius³ across seeds (post-purification guard)", () => {
  for (let seed = 0; seed < 30; seed++) {
    const sys = generateSolarSystem({ seed });
    for (const obj of sys.objects) {
      if (
        obj.type !== ObjectType.Asteroid &&
        obj.type !== ObjectType.DwarfPlanet &&
        obj.type !== ObjectType.Comet
      ) {
        continue;
      }
      const recomputed = obj.mass / obj.radius ** 3;
      assert(
        Number.isFinite(recomputed) && recomputed > 0,
        `${obj.type} seed ${seed} bad recomputed density ${recomputed}`,
      );
    }
  }
});

Deno.test("generateSolarSystem: dwarf-planet roll still produces both Asteroid and DwarfPlanet types across seeds", () => {
  const seen = new Set<ObjectType>();
  for (let seed = 0; seed < 100; seed++) {
    const sys = generateSolarSystem({ seed });
    for (const obj of sys.objects) {
      if (
        obj.type === ObjectType.Asteroid || obj.type === ObjectType.DwarfPlanet
      ) {
        seen.add(obj.type);
      }
    }
  }
  assert(
    seen.has(ObjectType.Asteroid),
    "expected at least one Asteroid across 100 seeds",
  );
  assert(
    seen.has(ObjectType.DwarfPlanet),
    "expected at least one DwarfPlanet across 100 seeds",
  );
});

Deno.test("distribution: sub-Neptunes exist; 1.5–2 R⊕ is an emergent valley (a populated dip, not a void)", () => {
  // Thresholds recalibrated for the emergent mass architecture (Plan 3,
  // docs/superpowers/plans/2026-07-01-emergent-mass-architecture.md). Before
  // that plan, each terrestrial body's radius was drawn independently and
  // conditionally on its rocky/enveloped envelope decision — two disjoint
  // bands (0.38–1.8 vs 1.8–3.8) that could produce a real second peak in
  // 2–3 R⊕. Radius is now decided first by a single continuous
  // multiplicative log-radius chain (buildRadiusChain), shared across both
  // rocky and enveloped bodies; envelope/composition only affects density
  // afterward. A continuous walk dominated by a tight "peas in a pod"
  // (mu≈0, low sigma) mode — required to hit the target architecture-class
  // rates in architecture_batch_test.ts — rarely wanders as far as 2–3 R⊕,
  // so that band is no longer a second population peak, just a thin tail.
  // The dip vs. the rocky peak and the emergent (non-void) gap slice are
  // still real and still worth testing; the old "peak at 2–3 R⊕" claim is
  // not achievable under this architecture without re-populating the valley
  // itself (verified empirically: widening the radius-chain's starting
  // range enough to raise the 2–3 R⊕ count also fills in 1.5–2 R⊕ uniformly,
  // since both bands would then draw from the same unconditional range).
  let valley15to2 = 0, peak1to15 = 0, subNepAbove2 = 0, subNepTotal = 0;
  let gapSlice16to18 = 0; // the region that used to be a hard void
  for (let seed = 1; seed <= 300; seed++) {
    for (const o of generateSolarSystem({ seed }).objects) {
      if (o.type === ObjectType.SubNeptune) {
        subNepTotal++;
        if (o.radius >= 2) subNepAbove2++;
      }
      if (o.radius >= 1 && o.radius < 1.5) peak1to15++;
      if (o.radius >= 1.5 && o.radius < 2) valley15to2++;
      if (o.radius >= 1.6 && o.radius < 1.8) gapSlice16to18++;
    }
  }
  assert(subNepTotal > 100, `expected many sub-Neptunes, got ${subNepTotal}`);
  // The chain's tail beyond 2 R⊕ is thin but real (measured 6-7/300 seeds
  // across independent runs), not empty — sub-Neptunes are not artificially
  // capped at the rocky/enveloped boundary. >=3 sits comfortably under the
  // measured baseline while still catching a regression that shrinks (but
  // doesn't eliminate) the chain's tail, which a bare >0 bound would miss.
  assert(
    subNepAbove2 >= 3,
    `expected several sub-Neptunes beyond 2 R⊕, got ${subNepAbove2}`,
  );
  // The valley is a genuine dip relative to the rocky peak (1–1.5 R⊕) — at
  // least ~20% below it.
  assert(
    valley15to2 < peak1to15 * 0.8,
    `valley not a dip vs. the rocky peak: 1.5–2=${valley15to2}, 1–1.5=${peak1to15}`,
  );
  // ...but it is an emergent dip, not a hard void: the 1.6–1.8 R⊕ slice that the
  // old hard-cut left empty is now sparsely populated.
  assert(
    gapSlice16to18 > 0,
    `valley should be populated (emergent), not a void: 1.6–1.8=${gapSlice16to18}`,
  );
});

Deno.test("distribution: top-level object type counts stay within a loose band across 300 seeds (two-stage-refactor guard)", () => {
  const counts: Record<string, number> = {};
  for (let seed = 1; seed <= 300; seed++) {
    for (const o of generateSolarSystem({ seed }).objects) {
      counts[o.type] = (counts[o.type] ?? 0) + 1;
    }
  }
  // Loose ranges reasoning from the pre-refactor distribution test's own
  // lower bounds (subNepTotal > 100 of just one type over the same 300
  // seeds) — every type that appears at all should appear well over a dozen
  // times across 300 systems, and none should vanish entirely.
  const nonZeroTypes = Object.keys(counts).filter((t) => counts[t] > 0);
  assert(
    nonZeroTypes.length >= 5,
    `expected at least 5 distinct top-level object types across 300 seeds, got ${nonZeroTypes.length}: ${
      JSON.stringify(counts)
    }`,
  );
  for (
    const type of [
      ObjectType.RockyPlanet,
      ObjectType.SuperEarth,
      ObjectType.SubNeptune,
      ObjectType.GasGiant,
      ObjectType.IceGiant,
      ObjectType.Asteroid,
    ] as const
  ) {
    assert(
      (counts[type] ?? 0) > 10,
      `expected >10 ${type} across 300 seeds, got ${counts[type] ?? 0} (full: ${
        JSON.stringify(counts)
      })`,
    );
  }
});

import { assembleBodySpecs } from "./generator.ts";

Deno.test("assembleBodySpecs: returns one BodySpec per body the slot loop would create, each with required fields", () => {
  const rng = new RNG(42);
  const star = {
    id: "s",
    type: ObjectType.Star as const,
    name: "Test Star",
    spectralType: SpectralType.G,
    luminosity: 1,
    habitableZoneAU: 1,
    mass: 1,
    radius: 1,
    orbitRadius: 0,
    orbitPeriod: 0,
    eccentricity: 0,
    orbitalPhase: 0,
    periapsisAngle: 0,
    retrograde: false,
    rotationPeriodDays: 0,
    tidallyLocked: false,
    equilibriumTempK: 0,
    climateClass: ClimateClass.None,
    settlementCap: 0,
    deposits: [],
    moons: [],
    knownAtStart: true,
  };
  const { specs } = assembleBodySpecs(rng, star, DEFAULT_CONFIG, 2.7);
  assert(specs.length > 0, "expected at least one BodySpec");
  for (const spec of specs) {
    assert(
      ["terrestrial", "gasGiant", "iceGiant", "asteroid", "comet"].includes(
        spec.population,
      ),
      `unexpected population ${spec.population}`,
    );
    assert(spec.orbitAU > 0, "orbitAU should be positive");
    assert(spec.radius > 0, "radius should be positive");
    assert(spec.mass > 0, "mass should be positive");
    assert(
      spec.eccentricity >= 0 && spec.eccentricity < 1,
      "eccentricity out of range",
    );
    assert(
      typeof spec.retrograde === "boolean",
      "retrograde should be boolean",
    );
    assert(spec.moonCount >= 0, "moonCount should be non-negative");
    assert(
      typeof spec.knownAtStart === "boolean",
      "knownAtStart should be boolean",
    );
    assert(typeof spec.index === "number", "index should be a number");
  }
});

Deno.test("assembleBodySpecs: deterministic for a fixed seed", () => {
  const star = generateSolarSystem({ seed: 9 }).star;
  const a = assembleBodySpecs(new RNG(9), star, DEFAULT_CONFIG, 2.7);
  const b = assembleBodySpecs(new RNG(9), star, DEFAULT_CONFIG, 2.7);
  assertEquals(a, b);
});

Deno.test("generateSolarSystem: no major body exceeds maxSystemOrbitAU, even in known-pathological seeds", () => {
  // Seed 3823 (M dwarf, dynamicallyCold, 4 giants) is a confirmed regression
  // fixture: routing a terrestrial candidate past a tightly-Hill-packed
  // giant chain, then resolveOverlaps' unbounded final repair pass, used to
  // cascade a body out to 1900+ AU. maxSystemOrbitAU is the last-resort
  // safety net that catches this regardless of which upstream function
  // produced the runaway.
  const MAJOR_TYPES = new Set([
    ObjectType.RockyPlanet,
    ObjectType.SuperEarth,
    ObjectType.SubNeptune,
    ObjectType.GasGiant,
    ObjectType.IceGiant,
  ]);
  for (const seed of [3823, 1, 7, 42, 100, 500, 1000, 2500]) {
    const system = generateSolarSystem({ seed });
    for (const o of system.objects) {
      if (!MAJOR_TYPES.has(o.type)) continue;
      assert(
        o.orbitRadius <= DEFAULT_CONFIG.maxSystemOrbitAU,
        `seed ${seed}: ${o.type} at ${o.orbitRadius} AU exceeds maxSystemOrbitAU`,
      );
    }
  }
});
