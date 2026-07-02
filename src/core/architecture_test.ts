import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  classifyArchitecture,
  coefficientOfSimilarity,
  coefficientOfVariation,
} from "./architecture.ts";
import { ArchitectureClass } from "./types.ts";

// Masses in M⊕, inside-out: Mercury..Neptune. Paper: CS(M)=0.36, CV(M)=1.85, Ordered.
const SOLAR_SYSTEM_MASSES = [
  0.055,
  0.815,
  1.0,
  0.107,
  317.8,
  95.2,
  14.5,
  17.1,
];

Deno.test("coefficientOfSimilarity: matches Mishra et al.'s Solar System value (0.36)", () => {
  assertAlmostEquals(
    coefficientOfSimilarity(SOLAR_SYSTEM_MASSES),
    0.356,
    0.01,
  );
});

Deno.test("coefficientOfVariation: matches Mishra et al.'s Solar System value (1.85)", () => {
  assertAlmostEquals(
    coefficientOfVariation(SOLAR_SYSTEM_MASSES),
    1.853,
    0.01,
  );
});

Deno.test("coefficientOfSimilarity: zero for an exactly constant sequence", () => {
  assertAlmostEquals(coefficientOfSimilarity([2, 2, 2, 2]), 0, 1e-12);
});

Deno.test("coefficientOfVariation: zero for an exactly constant sequence", () => {
  assertAlmostEquals(coefficientOfVariation([2, 2, 2, 2]), 0, 1e-12);
});

Deno.test("coefficientOfSimilarity: positive for strictly increasing sequence (ordered)", () => {
  const cs = coefficientOfSimilarity([1, 2, 4, 8]);
  assertAlmostEquals(cs, Math.log10(2), 1e-12);
});

Deno.test("coefficientOfSimilarity: negative for strictly decreasing sequence (anti-ordered)", () => {
  const cs = coefficientOfSimilarity([8, 4, 2, 1]);
  assertAlmostEquals(cs, -Math.log10(2), 1e-12);
});

Deno.test("classifyArchitecture: Solar System classifies as Ordered", () => {
  const { architectureClass, cs, cv } = classifyArchitecture(
    SOLAR_SYSTEM_MASSES,
  );
  assertEquals(architectureClass, ArchitectureClass.Ordered);
  assertAlmostEquals(cs, 0.356, 0.01);
  assertAlmostEquals(cv, 1.853, 0.01);
});

Deno.test("classifyArchitecture: near-equal masses with low spread classify as Similar", () => {
  const { architectureClass } = classifyArchitecture([1.0, 1.05, 0.98, 1.02]);
  assertEquals(architectureClass, ArchitectureClass.Similar);
});

Deno.test("classifyArchitecture: near-equal CS but wide spread classifies as Mixed", () => {
  // CS stays ~0 (up then down cancels), but CV is large.
  const { architectureClass, cs } = classifyArchitecture([1, 20, 1, 20, 1]);
  assertAlmostEquals(cs, 0, 0.05);
  assertEquals(architectureClass, ArchitectureClass.Mixed);
});

Deno.test("classifyArchitecture: strictly decreasing sequence classifies as AntiOrdered", () => {
  const { architectureClass } = classifyArchitecture([100, 30, 8, 2]);
  assertEquals(architectureClass, ArchitectureClass.AntiOrdered);
});

Deno.test("classifyArchitecture: throws for fewer than 2 planets", () => {
  let threw = false;
  try {
    classifyArchitecture([1]);
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
});
