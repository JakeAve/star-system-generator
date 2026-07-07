import type {
  EccentricitySpec,
  GeneratorConfig,
  GiantEventDefinition,
  Star,
} from "./types.ts";
import type { RNG } from "./rng.ts";
import { nextSpacedOrbit } from "./spacing.ts";
import {
  type BodySpec,
  drawBodyPhysics,
  drawEccentricity,
  r3,
} from "./generator.ts";

/**
 * Draws one giant's physics (gasGiant vs iceGiant, chosen by
 * event.giantTypeMix) plus eccentricity/retrograde/moons/knownAtStart, but
 * not its orbit — placeGiantCluster needs each giant's mass before it can
 * space the next one, so orbit assignment happens in the caller loop.
 */
function drawGiantBody(
  rng: RNG,
  event: GiantEventDefinition,
  cfg: GeneratorConfig,
  starLuminosity: number,
  isKnown: boolean,
): Omit<BodySpec, "orbitAU" | "index"> {
  const totalMix = event.giantTypeMix.gasGiant + event.giantTypeMix.iceGiant;
  const roll = rng.next() * totalMix;
  const population: "gasGiant" | "iceGiant" = roll < event.giantTypeMix.gasGiant
    ? "gasGiant"
    : "iceGiant";
  // orbitAU doesn't affect gasGiant/iceGiant physics (fixed radius/density
  // bands, no insolation dependence) — 1 is a placeholder, never read back.
  const physics = drawBodyPhysics(rng, population, 1, cfg, starLuminosity);
  const eccSpec: EccentricitySpec = event.eccentricityRange ??
    cfg.eccentricityDefaults[physics.resolvedType];
  const eccentricity = r3(drawEccentricity(rng, eccSpec));
  const retrogradeProbability = event.retrogradeProbability ??
    cfg.retrogradeDefaults[physics.resolvedType];
  const retrograde = rng.next() < retrogradeProbability;
  const moonsRange = event.moonsRange ?? { min: 0, max: 0 };
  const moonCount = rng.int(moonsRange.min, moonsRange.max);
  const captureProbability = event.capturedMoons
    ? 1.0
    : cfg.captureProbabilityDefaults[physics.resolvedType];
  return {
    population,
    resolvedType: physics.resolvedType,
    radius: physics.radius,
    density: physics.density,
    mass: physics.mass,
    eccentricity,
    retrograde,
    moonCount,
    captureProbability,
    knownAtStart: isKnown,
    waterBonus: 0,
  };
}

/**
 * Places event.giantCount giants starting at firstOrbitAU, Hill-spacing
 * each subsequent giant from the previous one via the same nextSpacedOrbit
 * primitive the base sequence uses. Callers (reserveGiantOrbits,
 * applyMigrationSweep) each draw firstOrbitAU themselves before calling in.
 */
export function placeGiantCluster(
  rng: RNG,
  event: GiantEventDefinition,
  star: Star,
  cfg: GeneratorConfig,
  firstOrbitAU: number,
): BodySpec[] {
  const count = rng.int(event.giantCount.min, event.giantCount.max);
  const specs: BodySpec[] = [];
  let orbitAU = firstOrbitAU;
  let prevMass = 0;
  for (let i = 0; i < count; i++) {
    const isKnown = i < (event.knownCount ?? 0);
    const body = drawGiantBody(rng, event, cfg, star.luminosity, isKnown);
    if (i > 0) {
      orbitAU = nextSpacedOrbit(
        rng,
        prevMass,
        body.mass,
        orbitAU,
        star.mass,
        cfg.dynamicalSpacing,
      );
      // Ceiling: drop this giant and everything beyond it rather than
      // chain past where real wide-orbit planets are found.
      if (orbitAU > cfg.maxGiantOrbitAU) break;
    }
    specs.push({ ...body, orbitAU, index: i });
    prevMass = body.mass;
  }
  return specs;
}
