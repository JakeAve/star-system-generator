import { M_EARTH_IN_SOLAR } from "./generator.ts";
import type { RNG } from "./rng.ts";

/**
 * The mass/star cube-root term shared by the mutual Hill radius and the
 * spacing recurrence: cbrt((m_i + m_o) · M_EARTH_IN_SOLAR / (3 · M★)).
 * Masses in Earth masses (M⊕), star mass in solar masses (M☉).
 */
export function hillMassFactor(
  massInnerEarth: number,
  massOuterEarth: number,
  starMassSolar: number,
): number {
  return Math.cbrt(
    ((massInnerEarth + massOuterEarth) * M_EARTH_IN_SOLAR) /
      (3 * starMassSolar),
  );
}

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
  return hillMassFactor(massInnerEarth, massOuterEarth, starMassSolar) *
    ((aInnerAU + aOuterAU) / 2);
}

/** One standard-normal sample (mean 0, variance 1) via Box–Muller. */
export function standardNormal(rng: RNG): number {
  // u1 ∈ (0,1] avoids log(0); rng.next() ∈ [0,1).
  const u1 = 1 - rng.next();
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Draw Δ — the dynamical spacing in mutual Hill radii between adjacent bodies —
 * from a clamped log-normal fitted to the target mean and standard deviation.
 * Guaranteed ≥ floorMutualHill (the dynamical-stability limit). Clamped
 * draws land at floor · (1 + FLOOR_CLAMP_SAFETY_MARGIN) rather than exactly
 * at the floor: the orbit this Δ produces gets rounded (r2/rsig) before it
 * reaches a CelestialObject, and rounding two nearby orbits that are exactly
 * floor-separated in continuous space can tip their *rounded* separation
 * fractionally under the floor. The margin absorbs that without materially
 * shifting the spacing distribution.
 */
const FLOOR_CLAMP_SAFETY_MARGIN = 0.01;

export function drawDynamicalSpacing(
  rng: RNG,
  cfg: {
    floorMutualHill: number;
    meanMutualHill: number;
    sigmaMutualHill: number;
  },
): number {
  const m = cfg.meanMutualHill;
  const s = cfg.sigmaMutualHill;
  const sigmaLn = Math.sqrt(Math.log(1 + (s / m) ** 2));
  const muLn = Math.log(m) - (sigmaLn * sigmaLn) / 2;
  const draw = Math.exp(muLn + sigmaLn * standardNormal(rng));
  return Math.max(cfg.floorMutualHill * (1 + FLOOR_CLAMP_SAFETY_MARGIN), draw);
}

/**
 * Advances one Hill-radius-spaced step: draws Δ, computes the mass-dependent
 * mutual-Hill factor, and returns the next (outer) orbit given the inner
 * orbit already placed. Factored out of spaceOrbits so callers that must
 * interleave per-planet composition with placement (composition needs the
 * *previous* orbit before spacing can place the *next* one — see
 * assembleBaseSequence in generator.ts) can drive the recurrence one step at
 * a time instead of needing the full mass sequence up front.
 *
 * See the spaceOrbits docstring for the k-clamp caveat: the realized spacing
 * can undershoot floorMutualHill for very massive adjacent pairs.
 */
export function nextSpacedOrbit(
  rng: RNG,
  massInnerEarth: number,
  massOuterEarth: number,
  innerOrbitAU: number,
  starMassSolar: number,
  cfg: {
    floorMutualHill: number;
    meanMutualHill: number;
    sigmaMutualHill: number;
  },
): number {
  const delta = drawDynamicalSpacing(rng, cfg);
  const c = hillMassFactor(massInnerEarth, massOuterEarth, starMassSolar);
  const k = Math.min(0.9, (delta * c) / 2);
  return innerOrbitAU * (1 + k) / (1 - k);
}

/**
 * Place an inner→outer-ordered sequence of body masses into orbits using
 * mutual-Hill-radius spacing. Returns orbits (AU) in the same order, strictly
 * increasing, anchored at `innerEdgeAU`. The mass *sequence* is the caller's
 * decision (Stage-A assembly); this function only converts it to spaced orbits.
 * Masses are assumed positive (> 0); the documented input range is
 * 0.1–5000 M⊕, and a zero mass is out of scope (it degenerates the recurrence).
 *
 * The drawn Δ (from `drawDynamicalSpacing`) is always ≥ `floorMutualHill`, but
 * that floor is NOT guaranteed to survive translation into orbits. The
 * additive recurrence `a_{i} = a_{i-1} * (1+k)/(1-k)` requires `k = Δ·c/2 < 1`
 * to have a finite solution; for very massive adjacent pairs this can fail, so
 * `k` is clamped to 0.9. When the clamp engages, the *realized* mutual-Hill
 * separation of that pair can fall BELOW `floorMutualHill`. This is a known
 * limitation of the current recurrence, to be resolved when the spacer is
 * integrated into the generator (a later plan) — it is not fixed here.
 */
export function spaceOrbits(
  rng: RNG,
  massesEarth: number[],
  innerEdgeAU: number,
  starMassSolar: number,
  cfg: {
    floorMutualHill: number;
    meanMutualHill: number;
    sigmaMutualHill: number;
  },
): number[] {
  if (massesEarth.length === 0) return [];
  const orbits = [innerEdgeAU];
  for (let i = 1; i < massesEarth.length; i++) {
    orbits.push(
      nextSpacedOrbit(
        rng,
        massesEarth[i - 1],
        massesEarth[i],
        orbits[i - 1],
        starMassSolar,
        cfg,
      ),
    );
  }
  return orbits;
}

/**
 * If candidateOrbitAU lands inside any reserved giant's Hill sphere (sub-
 * floorMutualHill separation), re-anchors the candidate outward from that
 * giant via nextSpacedOrbit — guaranteeing it lands strictly outside. Walks
 * reservedOrbits in ascending order so a candidate routed past one giant is
 * then checked against the next (further-out) one in the same pass.
 */
export function routeAroundReservedOrbits(
  rng: RNG,
  candidateOrbitAU: number,
  candidateMassEarth: number,
  starMassSolar: number,
  reservedOrbits: { orbitAU: number; mass: number }[],
  cfg: {
    floorMutualHill: number;
    meanMutualHill: number;
    sigmaMutualHill: number;
  },
): number {
  let orbitAU = candidateOrbitAU;
  const sorted = [...reservedOrbits].sort((a, b) => a.orbitAU - b.orbitAU);
  for (const giant of sorted) {
    const mutualHill = mutualHillRadius(
      candidateMassEarth,
      giant.mass,
      orbitAU,
      giant.orbitAU,
      starMassSolar,
    );
    const sepInMutualHill = Math.abs(orbitAU - giant.orbitAU) / mutualHill;
    if (sepInMutualHill < cfg.floorMutualHill) {
      orbitAU = nextSpacedOrbit(
        rng,
        giant.mass,
        candidateMassEarth,
        giant.orbitAU,
        starMassSolar,
        cfg,
      );
    }
  }
  return orbitAU;
}

/**
 * Final defensive re-spacing pass over a fully-assembled, orbitAU-sorted
 * list (e.g. giants + base sequence, or the post-sweep survivor+giant
 * merge). Walks adjacent pairs and, for any pair whose separation is below
 * floorMutualHill, draws a fresh Δ and re-places the outer body — the same
 * guarantee spaceOrbits/nextSpacedOrbit give a freshly-built chain, applied
 * after two independently-spaced sub-sequences have been merged.
 */
export function resolveOverlaps(
  rng: RNG,
  ordered: { orbitAU: number; mass: number }[],
  starMassSolar: number,
  cfg: {
    floorMutualHill: number;
    meanMutualHill: number;
    sigmaMutualHill: number;
  },
): number[] {
  const orbits = ordered.map((o) => o.orbitAU);
  for (let i = 1; i < ordered.length; i++) {
    const mutualHill = mutualHillRadius(
      ordered[i - 1].mass,
      ordered[i].mass,
      orbits[i - 1],
      orbits[i],
      starMassSolar,
    );
    const sepInMutualHill = (orbits[i] - orbits[i - 1]) / mutualHill;
    if (sepInMutualHill < cfg.floorMutualHill) {
      orbits[i] = nextSpacedOrbit(
        rng,
        ordered[i - 1].mass,
        ordered[i].mass,
        orbits[i - 1],
        starMassSolar,
        cfg,
      );
    }
  }
  return orbits;
}
