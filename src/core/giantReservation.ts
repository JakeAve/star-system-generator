import type { GeneratorConfig, GiantEventDefinition, Star } from "./types.ts";
import type { RNG } from "./rng.ts";
import { placeGiantCluster } from "./giants.ts";
import type { BodySpec } from "./generator.ts";

/**
 * Order-of-operations step 2 (design doc): for "stayedPut" events
 * (dynamicallyCold, warmJupiter), picks each giant's final orbit *before*
 * the base sequence is assembled, so the base sequence's spacing pass can
 * route small planets around them (spacing.ts#routeAroundReservedOrbits).
 * The first giant's orbit is a uniform draw inside event.targetAU;
 * placeGiantCluster Hill-spaces any additional giants outward from there.
 */
export function reserveGiantOrbits(
  rng: RNG,
  event: GiantEventDefinition,
  star: Star,
  cfg: GeneratorConfig,
): BodySpec[] {
  const firstOrbitAU = rng.float(event.targetAU.min, event.targetAU.max) *
    star.habitableZoneAU;
  return placeGiantCluster(rng, event, star, cfg, firstOrbitAU);
}
