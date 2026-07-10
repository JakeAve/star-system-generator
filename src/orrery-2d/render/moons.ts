import { ClimateClass, type MoonRegime } from "../../core/types.ts";

export type MoonRenderKind =
  | "terrestrial"
  | "asteroidMoonlet"
  | "asteroidIrregular"
  | "dwarfStyle";

/**
 * `regular`/`impact` are NOT distinct render paths — they're round,
 * solid-density bodies just like rockyPlanet/superEarth, and reuse that
 * exact terrestrial matrix (including the seeded chance of maria on a
 * Barren roll — impact-melt plains aren't a separate category). Only the
 * regimes that AREN'T round terrestrial worlds need something else:
 * moonlet/irregular reuse the asteroid look (debris-scale), binary reuses
 * the dwarf-planet single-body look (a binary companion is just another
 * small round body positioned by the existing generic orbit renderer — no
 * special "attached companion" compositing).
 *
 * A `switch` with no `default` here is deliberate: adding a new
 * `MoonRegime` to core/types.ts without updating this function is a
 * compile error, not a silent fallback — the intended guardrail for
 * "handle more types in the future" from the design spec.
 */
export function moonRenderKind(regime: MoonRegime): MoonRenderKind {
  switch (regime) {
    case "regular":
    case "impact":
      return "terrestrial";
    case "moonlet":
      return "asteroidMoonlet";
    case "irregular":
      return "asteroidIrregular";
    case "binary":
      return "dwarfStyle";
  }
}

/**
 * Climate tint (brightness units, via color.ts's `tint`) layered onto the
 * asteroid-styled moon regimes (moonlet/irregular) so a debris-scale body
 * still reads its temperature even though it has no surface-character axis
 * of its own. Not used by the terrestrial/dwarfStyle regimes — they already
 * carry full climate-driven color tables.
 */
export const MOON_CLIMATE_TINT: Record<ClimateClass, number> = {
  [ClimateClass.Lava]: 25,
  [ClimateClass.Hot]: 12,
  [ClimateClass.Warm]: 0,
  [ClimateClass.Temperate]: -8,
  [ClimateClass.Frozen]: -20,
  [ClimateClass.None]: 0,
};
