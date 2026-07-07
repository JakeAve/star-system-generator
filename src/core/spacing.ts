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
 * Hard ceiling on the orbit ratio one spacing step may produce, even when
 * honoring floorMutualHill would demand more (very massive pairs around
 * low-mass stars). Real systems in that regime — e.g. GJ 876's giant pair —
 * sit closer than the classical stability floor, protected by resonance,
 * so we accept sub-floor spacing rather than a runaway orbit chain.
 * (Pre-0.19 the clamp was k ≤ 0.9, i.e. ratio ≤ 19, which let giant chains
 * run away to thousands of AU.)
 */
export const MAX_FLOOR_ORBIT_RATIO = 4;

/**
 * Advances one Hill-radius-spaced step: draws Δ, computes the mass-dependent
 * mutual-Hill factor, and returns the next (outer) orbit given the inner
 * orbit already placed. Factored out of spaceOrbits so callers that must
 * interleave per-planet composition with placement (composition needs the
 * *previous* orbit before spacing can place the *next* one — see
 * assembleBaseSequence in generator.ts) can drive the recurrence one step at
 * a time instead of needing the full mass sequence up front.
 *
 * See the spaceOrbits docstring for the ratio-cap semantics: the realized spacing
 * can undershoot floorMutualHill only when the floor would demand an orbit ratio
 * above MAX_FLOOR_ORBIT_RATIO (very massive pairs around low-mass stars, e.g. GJ 876).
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
    maxOrbitRatio: number;
  },
): number {
  const delta = drawDynamicalSpacing(rng, cfg);
  const c = hillMassFactor(massInnerEarth, massOuterEarth, starMassSolar);
  const kDrawn = (delta * c) / 2;
  // k maps to the orbit ratio (1+k)/(1-k); inverting, ratio R needs
  // k = (R-1)/(R+1).
  const kSoft = (cfg.maxOrbitRatio - 1) / (cfg.maxOrbitRatio + 1);
  const kHard = (MAX_FLOOR_ORBIT_RATIO - 1) / (MAX_FLOOR_ORBIT_RATIO + 1);
  // Smallest k that still realizes the stability floor for this pair.
  const kFloor = (cfg.floorMutualHill * (1 + FLOOR_CLAMP_SAFETY_MARGIN) * c) /
    2;
  // Cap the drawn spacing at maxOrbitRatio — but never below what the
  // floor demands, and never above the hard ceiling.
  const k = Math.min(kDrawn, Math.min(kHard, Math.max(kSoft, kFloor)));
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
 * that floor is NOT guaranteed to survive translation into orbits when the pair
 * is extremely massive relative to the star. The spacing clamping logic is:
 * the soft cap (maxOrbitRatio) is applied when possible, but the mutual-Hill
 * floor overrides it when needed (for very heavy pairs), up to the hard ceiling
 * MAX_FLOOR_ORBIT_RATIO = 4. Beyond that ceiling, sub-floor spacing is accepted
 * rather than allowing runaway orbit chains (GJ 876 regime: real resonance-protected
 * systems sit below the classical stability floor).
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
    maxOrbitRatio: number;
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
 *
 * Total displacement from the pre-routing orbit is capped at
 * MAX_FLOOR_ORBIT_RATIO. Without this, a tightly-Hill-packed giant cluster
 * (e.g. several giants around a low-mass star, each already spaced from the
 * previous by a hard-ceiling ratio) can cascade: routing a small candidate
 * past giant_i via the same recurrence that placed giant_(i+1) from giant_i
 * tends to land the candidate almost exactly at giant_(i+1)'s orbit,
 * triggering another reroute, then another — compounding into a runaway
 * thousands of AU out (observed: a 4-giant dynamicallyCold M-dwarf system
 * pushed a terrestrial candidate from ~1 AU to over 1000 AU). Once the cap
 * is hit, remaining giants are accepted at whatever (possibly sub-floor)
 * separation results, the same "accept sub-floor beyond a ceiling" trade
 * nextSpacedOrbit itself makes for a single pairwise step.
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
    maxOrbitRatio: number;
  },
): number {
  let orbitAU = candidateOrbitAU;
  const ceilingAU = candidateOrbitAU * MAX_FLOOR_ORBIT_RATIO;
  const sorted = [...reservedOrbits].sort((a, b) => a.orbitAU - b.orbitAU);
  for (const giant of sorted) {
    if (orbitAU >= ceilingAU) break;
    const mutualHill = mutualHillRadius(
      candidateMassEarth,
      giant.mass,
      orbitAU,
      giant.orbitAU,
      starMassSolar,
    );
    const sepInMutualHill = Math.abs(orbitAU - giant.orbitAU) / mutualHill;
    if (sepInMutualHill < cfg.floorMutualHill) {
      orbitAU = Math.min(
        nextSpacedOrbit(
          rng,
          giant.mass,
          candidateMassEarth,
          giant.orbitAU,
          starMassSolar,
          cfg,
        ),
        ceilingAU,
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
    maxOrbitRatio: number;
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
