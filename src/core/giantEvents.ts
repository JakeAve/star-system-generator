import type { GeneratorConfig, GiantEventType, SpectralType } from "./types.ts";
import type { RNG } from "./rng.ts";

/**
 * One weighted roll over the 5 giant-event outcomes for this system's star,
 * replacing the old pickArchetypeWeights/MigrationArchetype pick. "none"
 * means the base sequence runs completely untouched — no giant, no
 * reservation/sweep mechanism (see giantSweep.ts / giantReservation.ts).
 */
export function pickGiantEvent(
  rng: RNG,
  spectralType: SpectralType,
  cfg: GeneratorConfig,
): GiantEventType {
  const realTypes = Object.keys(cfg.giantEvents) as Exclude<
    GiantEventType,
    "none"
  >[];
  const options: Array<{ value: GiantEventType; weight: number }> = [];
  options.push({
    value: "none",
    weight: cfg.noneEventWeight[spectralType] ?? 0,
  });
  for (const type of realTypes) {
    options.push({
      value: type as GiantEventType,
      weight: cfg.giantEvents[type].weight[spectralType] ?? 0,
    });
  }
  const filtered = options.filter((o) => o.weight > 0);
  if (filtered.length === 0) return "none";
  return rng.weightedPick(filtered);
}
