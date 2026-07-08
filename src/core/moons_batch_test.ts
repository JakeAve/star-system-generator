// src/core/moons_batch_test.ts — population statistics over many systems.
// Pins the spec's §Testing targets; tune MOON_GENERATION count knobs
// (poissonMeanMax, moonlets.count, saturnType.minorCount) if these drift.
import { assert } from "@std/assert";
import { generateSolarSystem } from "./generator.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import { hillRadiusAU, passesHardGate, tidalCapacity } from "./moons.ts";
import { ObjectType } from "./types.ts";

// 300 seeds left eligibleSmallTerrestrials (small rocky/super-Earth parents
// with fTide === 1) under the 50-sample floor; raised to 1500 per the task
// brief's sanctioned sample-size adjustment. All other population bands were
// already within range at 300 — no MOON_GENERATION knobs needed tuning.
const SYSTEMS = 1500;

Deno.test("moon population statistics over 1500 systems", () => {
  const mg = DEFAULT_CONFIG.moonGeneration;
  let coldGasGiants = 0, coldGasGiantMoons = 0;
  let coldIceGiants = 0, coldIceGiantMoons = 0;
  let eligibleSmallTerrestrials = 0, withImpactMoon = 0;
  let irregulars = 0, retrogradeIrregulars = 0;
  let ringEligibleGiants = 0, ringedGiants = 0;
  let gateFailedWithMoons = 0;

  for (let seed = 0; seed < SYSTEMS; seed++) {
    const sys = generateSolarSystem({ seed });
    for (const o of sys.objects) {
      const body = {
        orbitAU: o.orbitRadius,
        radius: o.radius,
        // density back-derived: mass = density·radius³
        density: o.mass / o.radius ** 3,
        mass: o.mass,
      };
      const fTide = tidalCapacity(o.orbitRadius, sys.star.mass, mg.tidalRamp);
      const isGiant = o.type === ObjectType.GasGiant ||
        o.type === ObjectType.IceGiant;

      if (!passesHardGate(body, sys.star.mass, mg)) {
        if (o.moons.length > 0 || o.rings) gateFailedWithMoons++;
        continue;
      }
      if (isGiant) {
        ringEligibleGiants++;
        if (o.rings) ringedGiants++;
      }
      if (o.type === ObjectType.GasGiant && fTide === 1) {
        coldGasGiants++;
        coldGasGiantMoons += o.moons.length;
      }
      if (o.type === ObjectType.IceGiant && fTide === 1) {
        coldIceGiants++;
        coldIceGiantMoons += o.moons.length;
      }
      const smallTerrestrial = (o.type === ObjectType.RockyPlanet ||
        o.type === ObjectType.SuperEarth) &&
        o.radius < mg.terrestrial.impactMaxParentRadiusRe;
      if (smallTerrestrial && fTide === 1) {
        eligibleSmallTerrestrials++;
        if (o.moons.some((m) => m.moonRegime === "impact")) withImpactMoon++;
      }
      for (const m of o.moons) {
        // stability invariant: every moon inside the retrograde Hill bound
        const rH = hillRadiusAU(o.orbitRadius, o.mass, sys.star.mass);
        assert(
          m.orbitRadius <= 0.66 * rH,
          `seed ${seed}: moon at ${m.orbitRadius} beyond 0.66 r_H (${rH})`,
        );
        if (m.moonRegime === "irregular") {
          irregulars++;
          if (m.retrograde) retrogradeIrregulars++;
        } else {
          assert(!m.retrograde, `seed ${seed}: non-irregular retrograde moon`);
        }
      }
    }
  }

  assert(
    gateFailedWithMoons === 0,
    `${gateFailedWithMoons} gate-failed bodies with moons/rings`,
  );

  const gasMean = coldGasGiantMoons / Math.max(1, coldGasGiants);
  assert(
    coldGasGiants >= 20,
    `sample too small: ${coldGasGiants} cold gas giants`,
  );
  assert(
    gasMean >= 14 && gasMean <= 32,
    `cold gas giant mean moons ${gasMean}`,
  );

  const iceMean = coldIceGiantMoons / Math.max(1, coldIceGiants);
  assert(
    coldIceGiants >= 10,
    `sample too small: ${coldIceGiants} cold ice giants`,
  );
  assert(iceMean >= 8 && iceMean <= 22, `cold ice giant mean moons ${iceMean}`);

  const impactRate = withImpactMoon / Math.max(1, eligibleSmallTerrestrials);
  assert(
    eligibleSmallTerrestrials >= 50,
    `sample ${eligibleSmallTerrestrials}`,
  );
  assert(
    impactRate >= 0.08 && impactRate <= 0.22,
    `impact-moon rate ${impactRate}`,
  );

  const retroFrac = retrogradeIrregulars / Math.max(1, irregulars);
  assert(
    retroFrac >= 0.6 && retroFrac <= 0.85,
    `irregular retro fraction ${retroFrac}`,
  );

  const ringRate = ringedGiants / Math.max(1, ringEligibleGiants);
  assert(ringRate >= 0.82 && ringRate <= 0.97, `ring incidence ${ringRate}`);
});
