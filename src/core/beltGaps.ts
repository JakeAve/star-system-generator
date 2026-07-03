import type { GeneratorConfig, Star } from "./types.ts";
import { ObjectType } from "./types.ts";
import type { RNG } from "./rng.ts";
import { mutualHillRadius } from "./spacing.ts";
import {
  type BodySpec,
  drawAsteroidOrDwarfPhysics,
  drawBodyPhysics,
  drawEccentricity,
  r3,
} from "./generator.ts";

interface Gap {
  lowAU: number;
  highAU: number;
  /** Set when one side of the gap is a giant — drives probability/density scaling. */
  giantMassEarth?: number;
}

function isGiant(spec: BodySpec): boolean {
  return spec.resolvedType === ObjectType.GasGiant ||
    spec.resolvedType === ObjectType.IceGiant;
}

function findGaps(
  ordered: BodySpec[],
  star: Star,
  cfg: GeneratorConfig,
): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 0; i < ordered.length - 1; i++) {
    const inner = ordered[i];
    const outer = ordered[i + 1];
    const mutualHill = mutualHillRadius(
      inner.mass,
      outer.mass,
      inner.orbitAU,
      outer.orbitAU,
      star.mass,
    );
    const sepInMutualHill = (outer.orbitAU - inner.orbitAU) / mutualHill;
    if (sepInMutualHill > cfg.beltGaps.minGapMutualHill) {
      const giantMassEarth = isGiant(inner)
        ? inner.mass
        : isGiant(outer)
        ? outer.mass
        : undefined;
      gaps.push({
        lowAU: inner.orbitAU,
        highAU: outer.orbitAU,
        giantMassEarth,
      });
    }
  }
  const last = ordered[ordered.length - 1];
  gaps.push({
    lowAU: last.orbitAU,
    highAU: last.orbitAU + cfg.beltGaps.outerEdge.widthAU,
  });
  return gaps;
}

/**
 * Order-of-operations step 5 (design doc): walks the final orbit-sorted
 * sequence (giants + base sequence, already merged and re-spaced by the
 * caller), identifies dynamical gaps, and independently rolls a belt for
 * each — giant-adjacent gaps scale probability/count with the adjacent
 * giant's mass; the always-present outer-edge gap rolls at a flat rate.
 * `extraBeltMass` (grandTack's converted swept mass) forces whichever gap
 * is nearest `nearAU` to fire, with a count bonus proportional to
 * `massEarth`. Returns only the new belt BodySpecs — the caller
 * concatenates them onto `ordered`.
 */
export function placeBeltsInGaps(
  rng: RNG,
  ordered: BodySpec[],
  star: Star,
  cfg: GeneratorConfig,
  extraBeltMass?: { nearAU: number; massEarth: number },
): BodySpec[] {
  if (ordered.length === 0) return [];
  const gaps = findGaps(ordered, star, cfg);

  let boostedGapIdx = -1;
  if (extraBeltMass) {
    let bestDist = Infinity;
    gaps.forEach((gap, i) => {
      const center = (gap.lowAU + gap.highAU) / 2;
      const dist = Math.abs(center - extraBeltMass.nearAU);
      if (dist < bestDist) {
        bestDist = dist;
        boostedGapIdx = i;
      }
    });
  }

  const belts: BodySpec[] = [];
  let asteroidIdx = 0;
  let cometIdx = 0;

  gaps.forEach((gap, i) => {
    const isGiantAdjacent = gap.giantMassEarth !== undefined;
    const gc = isGiantAdjacent
      ? cfg.beltGaps.giantAdjacent
      : cfg.beltGaps.outerEdge;
    const isBoosted = i === boostedGapIdx;
    const probability = isGiantAdjacent
      ? Math.min(
        1,
        cfg.beltGaps.giantAdjacent.baseProbability +
          (gap.giantMassEarth! / 100) *
            cfg.beltGaps.giantAdjacent.probabilityPerHundredEarthMasses,
      )
      : cfg.beltGaps.outerEdge.probability;
    const fires = isBoosted || rng.next() < probability;
    if (!fires) return;

    const bonusCount = isBoosted
      ? Math.min(20, Math.floor(extraBeltMass!.massEarth / 5))
      : 0;
    const count = rng.int(gc.countRange.min, gc.countRange.max) + bonusCount;
    const gapWidth = gap.highAU - gap.lowAU;
    const bandMin = gap.lowAU + gapWidth * 0.1;
    const bandMax = gap.highAU - gapWidth * 0.1;

    for (let n = 0; n < count; n++) {
      const orbitAU = rng.float(bandMin, bandMax);
      const isComet = rng.next() < gc.cometFraction;
      if (isComet) {
        const physics = drawBodyPhysics(
          rng,
          "comet",
          orbitAU,
          cfg,
          star.luminosity,
        );
        belts.push({
          population: "comet",
          resolvedType: physics.resolvedType,
          orbitAU,
          radius: physics.radius,
          density: physics.density,
          mass: physics.mass,
          eccentricity: r3(
            drawEccentricity(rng, cfg.eccentricityDefaults[ObjectType.Comet]),
          ),
          retrograde: rng.next() < cfg.retrogradeDefaults[ObjectType.Comet],
          moonCount: 0,
          captureProbability: 0,
          knownAtStart: false,
          waterBonus: 0,
          index: cometIdx++,
        });
      } else {
        const physics = drawAsteroidOrDwarfPhysics(
          rng,
          cfg,
          cfg.beltGaps.dwarfPlanetChance,
        );
        belts.push({
          population: "asteroid",
          resolvedType: physics.resolvedType,
          orbitAU,
          radius: physics.radius,
          density: physics.density,
          mass: physics.mass,
          eccentricity: r3(
            drawEccentricity(
              rng,
              cfg.eccentricityDefaults[physics.resolvedType],
            ),
          ),
          retrograde: rng.next() < cfg.retrogradeDefaults[physics.resolvedType],
          moonCount: 0,
          captureProbability: 0,
          knownAtStart: false,
          waterBonus: 0,
          index: asteroidIdx++,
        });
      }
    }
  });

  return belts;
}
