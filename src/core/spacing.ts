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
 * Guaranteed ≥ floorMutualHill (the dynamical-stability limit).
 */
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
  return Math.max(cfg.floorMutualHill, draw);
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
