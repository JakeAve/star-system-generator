import { M_EARTH_IN_SOLAR } from "./generator.ts";

/**
 * Mutual Hill radius (AU) of two adjacent bodies. The length scale that governs
 * dynamical interactions between neighbours. Masses in Earth masses (M⊕),
 * orbits in AU, star mass in solar masses (M☉).
 */
export function mutualHillRadius(
  massInnerEarth: number,
  massOuterEarth: number,
  aInnerAU: number,
  aOuterAU: number,
  starMassSolar: number,
): number {
  const massTermSolar = (massInnerEarth + massOuterEarth) * M_EARTH_IN_SOLAR;
  return Math.cbrt(massTermSolar / (3 * starMassSolar)) *
    ((aInnerAU + aOuterAU) / 2);
}
