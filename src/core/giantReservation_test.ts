import { assert } from "@std/assert";
import { reserveGiantOrbits } from "./giantReservation.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import { RNG } from "./rng.ts";
import { ClimateClass, ObjectType, SpectralType } from "./types.ts";
import type { Star } from "./types.ts";

function makeStar(): Star {
  return {
    id: "s",
    type: ObjectType.Star,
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
}

Deno.test("reserveGiantOrbits: first giant lands inside the event's targetAU (hz-relative) band", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.warmJupiter;
  for (let seed = 0; seed < 50; seed++) {
    const specs = reserveGiantOrbits(
      new RNG(seed),
      event,
      star,
      DEFAULT_CONFIG,
    );
    const lowAU = event.targetAU.min * star.habitableZoneAU;
    const highAU = event.targetAU.max * star.habitableZoneAU;
    assert(
      specs[0].orbitAU >= lowAU && specs[0].orbitAU <= highAU,
      `first giant orbit ${specs[0].orbitAU} outside [${lowAU}, ${highAU}]`,
    );
  }
});

Deno.test("reserveGiantOrbits: multi-giant dynamicallyCold clusters are mutually Hill-spaced outward", () => {
  const star = makeStar();
  const event = {
    ...DEFAULT_CONFIG.giantEvents.dynamicallyCold,
    giantCount: { min: 3, max: 3 },
  };
  const specs = reserveGiantOrbits(new RNG(11), event, star, DEFAULT_CONFIG);
  assert(specs.length === 3);
  assert(specs[1].orbitAU > specs[0].orbitAU);
  assert(specs[2].orbitAU > specs[1].orbitAU);
});

Deno.test("reserveGiantOrbits: deterministic for a fixed seed", () => {
  const star = makeStar();
  const event = DEFAULT_CONFIG.giantEvents.dynamicallyCold;
  const a = reserveGiantOrbits(new RNG(5), event, star, DEFAULT_CONFIG);
  const b = reserveGiantOrbits(new RNG(5), event, star, DEFAULT_CONFIG);
  assert(JSON.stringify(a) === JSON.stringify(b));
});
