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
  /** Mass of the real body sitting at `lowAU` — used for the Hill-floor check. */
  innerMassEarth: number;
  /**
   * Mass of the real body sitting at `highAU`. Undefined for the
   * always-present outer-edge gap, whose `highAU` is just an edge marker
   * with no body there to check against.
   */
  outerMassEarth?: number;
}

function isGiant(spec: BodySpec): boolean {
  return spec.resolvedType === ObjectType.GasGiant ||
    spec.resolvedType === ObjectType.IceGiant;
}

/**
 * Identifies dynamical gaps between adjacent bodies in `ordered`, plus the
 * always-present outer-edge gap beyond the outermost body. A pair-gap
 * qualifies when either its mutual-Hill separation exceeds
 * `minGapMutualHill`, or its orbit ratio (outer/inner) meets
 * `minGapOrbitRatio` — the latter is required because Δ = sep/mutualHill
 * has a hard algebraic ceiling next to a gas giant that a mutual-Hill
 * threshold alone can never clear.
 */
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
    const qualifies = sepInMutualHill > cfg.beltGaps.minGapMutualHill ||
      outer.orbitAU / inner.orbitAU >= cfg.beltGaps.minGapOrbitRatio;
    if (qualifies) {
      const giantMassEarth = isGiant(inner)
        ? inner.mass
        : isGiant(outer)
        ? outer.mass
        : undefined;
      gaps.push({
        lowAU: inner.orbitAU,
        highAU: outer.orbitAU,
        giantMassEarth,
        innerMassEarth: inner.mass,
        outerMassEarth: outer.mass,
      });
    }
  }
  const last = ordered[ordered.length - 1];
  const outerWidthAU = Math.max(
    cfg.beltGaps.outerEdge.widthAU,
    last.orbitAU * cfg.beltGaps.outerEdge.widthFactor,
  );
  gaps.push({
    lowAU: last.orbitAU,
    highAU: last.orbitAU + outerWidthAU,
    giantMassEarth: isGiant(last) ? last.mass : undefined,
    innerMassEarth: last.mass,
  });
  return gaps;
}

// Builders round orbitAU (rsig, 6 significant figures) before it lands on
// the final CelestialObject; targeting the floor exactly here can round
// down just past it. Padding the target by this much absorbs that rounding.
const ORBIT_ROUNDING_SAFETY_MARGIN = 0.02;
// At very small orbits (well inside 1 AU) the mutual-Hill radius itself is
// tiny, so the Hill-floor-plus-margin check above can be satisfied by two
// orbits separated by far less than rounding can resolve — they'd then
// round to (near-)identical orbitAU. Require this minimum raw separation too.
const MIN_RAW_SEPARATION_AU = 0.015;
// Bounded retries per belt body before giving up and dropping it — placing
// one fewer body in a gap is preferable to placing one that violates the
// dynamical-spacing floor against a neighbour.
const MAX_ORBIT_DRAW_ATTEMPTS = 30;

/**
 * Draws a belt-body orbit within [bandMin, bandMax], retrying until the
 * candidate clears `floorMutualHill` mutual-Hill-radii of separation
 * (mutualHillRadius, same helper the rest of the file uses) from every
 * anchor — the gap's bordering bodies only (inner always, outer when the
 * gap isn't the outer edge). Debris is never checked against other debris
 * already placed in the same gap: belts pack (real analog: collisional
 * families, resonant groups, Trojans sharing Jupiter's orbit). Returns
 * null if no draw clears the floor within the retry budget (e.g. an
 * unusually massive bordering giant), so the caller can simply skip that
 * body rather than place a sub-floor one.
 */
function drawBeltOrbitAU(
  rng: RNG,
  bandMin: number,
  bandMax: number,
  bodyMass: number,
  anchors: { orbitAU: number; mass: number }[],
  starMassSolar: number,
  floorMutualHill: number,
): number | null {
  const targetFloor = floorMutualHill + ORBIT_ROUNDING_SAFETY_MARGIN;
  for (let attempt = 0; attempt < MAX_ORBIT_DRAW_ATTEMPTS; attempt++) {
    const orbitAU = rng.float(bandMin, bandMax);
    const clearsAll = anchors.every((anchor) => {
      const rawSep = Math.abs(orbitAU - anchor.orbitAU);
      if (rawSep < MIN_RAW_SEPARATION_AU) return false;
      const mutualHill = mutualHillRadius(
        anchor.mass,
        bodyMass,
        anchor.orbitAU,
        orbitAU,
        starMassSolar,
      );
      const sepInMutualHill = rawSep / mutualHill;
      return sepInMutualHill >= targetFloor;
    });
    if (clearsAll) return orbitAU;
  }
  return null;
}

/**
 * Order-of-operations step 5 (design doc): walks the final orbit-sorted
 * sequence (giants + base sequence, already merged and re-spaced by the
 * caller), identifies dynamical gaps, and independently rolls a belt for
 * each — giant-adjacent gaps scale probability/count with the adjacent
 * giant's mass; the always-present outer-edge gap rolls at a flat rate.
 * Within a gap, each belt body's orbit is Hill-floor-checked (at
 * planetClearanceMutualHill) only against the gap's bordering planets
 * (see drawBeltOrbitAU) — debris is never checked against other debris,
 * since belts pack — and bodies that can't find a safe orbit within the
 * retry budget are dropped rather than placed sub-floor.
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

    const anchors: { orbitAU: number; mass: number }[] = [
      { orbitAU: gap.lowAU, mass: gap.innerMassEarth },
      ...(gap.outerMassEarth !== undefined
        ? [{ orbitAU: gap.highAU, mass: gap.outerMassEarth }]
        : []),
    ];

    for (let n = 0; n < count; n++) {
      const isComet = rng.next() < gc.cometFraction;
      if (isComet) {
        const physics = drawBodyPhysics(
          rng,
          "comet",
          gap.lowAU,
          cfg,
          star.luminosity,
        );
        const orbitAU = drawBeltOrbitAU(
          rng,
          bandMin,
          bandMax,
          physics.mass,
          anchors,
          star.mass,
          cfg.beltGaps.planetClearanceMutualHill,
        );
        if (orbitAU === null) continue;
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
        const orbitAU = drawBeltOrbitAU(
          rng,
          bandMin,
          bandMax,
          physics.mass,
          anchors,
          star.mass,
          cfg.beltGaps.planetClearanceMutualHill,
        );
        if (orbitAU === null) continue;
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
