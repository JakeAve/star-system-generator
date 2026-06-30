// src/core/classify.ts
// Pure, physics-first classification of celestial bodies.
// Structural type and climate are derived from (radius, density, equilibrium
// temperature) — never dictated by the generation slot.

import { ClimateClass, type GeneratorConfig, ObjectType } from "./types.ts";

/**
 * Black-body equilibrium temperature (K):
 *   T_eq = coeff · (L/L☉)^¼ · a^−½ · (1 − A)^¼
 * with a in AU. Earth (L=1, a=1, A=0.3) → ≈ 255 K.
 */
export function equilibriumTempK(
  luminositySolar: number,
  orbitAU: number,
  climate: GeneratorConfig["climate"],
): number {
  if (!(orbitAU > 0) || !(luminositySolar > 0)) return 0;
  return (
    climate.tEqCoeff *
    Math.pow(luminositySolar, 0.25) *
    Math.pow(orbitAU, -0.5) *
    Math.pow(1 - climate.albedo, 0.25)
  );
}

/** Map an equilibrium temperature (K) to its climate band. */
export function climateClassFor(
  tempK: number,
  climate: GeneratorConfig["climate"],
): ClimateClass {
  if (tempK >= climate.lavaMinK) return ClimateClass.Lava;
  if (tempK >= climate.hotMinK) return ClimateClass.Hot;
  if (tempK >= climate.warmMinK) return ClimateClass.Warm;
  if (tempK >= climate.temperateMinK) return ClimateClass.Temperate;
  return ClimateClass.Frozen;
}

/**
 * Derive the structural planet type from radius (R⊕) and bulk density (ρ⊕).
 * Giants are decided by radius; small planets are split by density (rocky vs
 * volatile envelope) then, for rocky bodies, by radius (rocky vs super-Earth).
 */
export function classifyStructural(
  radiusR: number,
  densityRho: number,
  pc: GeneratorConfig["planetClass"],
): ObjectType {
  if (radiusR >= pc.giantGasMinR) return ObjectType.GasGiant;
  if (radiusR >= pc.giantIceMinR) return ObjectType.IceGiant;
  if (densityRho < pc.rockyDensityMinRho) return ObjectType.SubNeptune;
  return radiusR >= pc.superEarthMinR
    ? ObjectType.SuperEarth
    : ObjectType.RockyPlanet;
}
