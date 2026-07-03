import type { GeneratorConfig, GiantEventDefinition, Star } from "./types.ts";
import type { RNG } from "./rng.ts";
import { placeGiantCluster } from "./giants.ts";
import type { BodySpec } from "./generator.ts";

export interface MigrationSweepResult {
  /** Surviving base-sequence bodies (outside the swept path), NOT yet re-spaced against the giants. */
  specs: BodySpec[];
  giantSpecs: BodySpec[];
  sweptMassEarth: number;
  sweptMidAU: number;
}

/**
 * Order-of-operations step 4 (design doc): for "migrated" events
 * (hotJupiter, grandTack), removes every base-sequence body strictly
 * inside the swept path [min(originAU, targetAU), max(originAU, targetAU)]
 * — origin is frost-line-relative (where migrating giants form), target is
 * hz-relative (their final band) — then places the giant(s) at the target
 * band via placeGiantCluster. Does not re-space survivors against the
 * newly-placed giants; the caller (assembleBodySpecs in generator.ts) runs
 * spacing.ts#resolveOverlaps over the merged, sorted list afterward.
 */
export function applyMigrationSweep(
  rng: RNG,
  event: GiantEventDefinition,
  baseSpecs: BodySpec[],
  star: Star,
  cfg: GeneratorConfig,
  frostLineAU: number,
): MigrationSweepResult {
  const originAU = rng.float(event.originAU!.min, event.originAU!.max) *
    frostLineAU;
  const targetAUSample = rng.float(event.targetAU.min, event.targetAU.max) *
    star.habitableZoneAU;
  const sweepLowAU = Math.min(originAU, targetAUSample);
  const sweepHighAU = Math.max(originAU, targetAUSample);

  const survivors: BodySpec[] = [];
  const swept: BodySpec[] = [];
  for (const spec of baseSpecs) {
    if (spec.orbitAU >= sweepLowAU && spec.orbitAU <= sweepHighAU) {
      swept.push(spec);
    } else {
      survivors.push(spec);
    }
  }
  const sweptMassEarth = swept.reduce((sum, s) => sum + s.mass, 0);
  const sweptMidAU = (sweepLowAU + sweepHighAU) / 2;

  const giantSpecs = placeGiantCluster(rng, event, star, cfg, targetAUSample);

  return { specs: survivors, giantSpecs, sweptMassEarth, sweptMidAU };
}
