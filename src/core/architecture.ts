import { ArchitectureClass } from "./types.ts";

/**
 * Coefficient of similarity (Mishra et al. 2023, Eq. 1): the mean base-10-log
 * step of `values` from one entry to the next, inside-out. ≈0 → similar
 * magnitude neighbours; positive → increasing (ordered); negative →
 * decreasing (anti-ordered).
 */
export function coefficientOfSimilarity(values: number[]): number {
  if (values.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < values.length - 1; i++) {
    sum += Math.log10(values[i + 1] / values[i]);
  }
  return sum / (values.length - 1);
}

/**
 * Coefficient of variation (Mishra et al. 2023, Eq. 2): population standard
 * deviation over the mean. Distinguishes "similar" (low spread) from "mixed"
 * (high spread) — both of which have C_S ≈ 0.
 */
export function coefficientOfVariation(values: number[]): number {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  return Math.sqrt(variance) / mean;
}

/**
 * Classifies a system's architecture from an inside-out ordered sequence of
 * a planetary quantity (mass, by convention). Boundaries from Mishra et al.
 * 2023, Eq. 3 — verified against their own worked Solar System example
 * (CS=0.36, CV=1.85, Ordered) in architecture_test.ts.
 */
export function classifyArchitecture(
  values: number[],
): { architectureClass: ArchitectureClass; cs: number; cv: number } {
  if (values.length < 2) {
    throw new Error(
      "classifyArchitecture requires at least 2 planets (Mishra et al. 2023 §3.2)",
    );
  }
  const cs = coefficientOfSimilarity(values);
  const cv = coefficientOfVariation(values);
  if (cs < -0.2) {
    return { architectureClass: ArchitectureClass.AntiOrdered, cs, cv };
  }
  if (cs > 0.2) {
    return { architectureClass: ArchitectureClass.Ordered, cs, cv };
  }
  const boundary = Math.sqrt(values.length - 1) / 2;
  return {
    architectureClass: cv > boundary
      ? ArchitectureClass.Mixed
      : ArchitectureClass.Similar,
    cs,
    cv,
  };
}
