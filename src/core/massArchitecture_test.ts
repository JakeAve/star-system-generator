import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  buildRadiusChain,
  drawMassArchitectureParams,
} from "./massArchitecture.ts";
import { RNG } from "./rng.ts";
import type { MassArchitectureConfig } from "./types.ts";

const CFG: MassArchitectureConfig = {
  baseRadiusRange: { min: 0.4, max: 1.6 },
  hyperModes: [
    { weight: 80, mu: 0, sigma: 0.05 },
    { weight: 8, mu: 0, sigma: 0.35 },
    { weight: 8, mu: -0.15, sigma: 0.08 },
    { weight: 1.5, mu: 0.15, sigma: 0.08 },
  ],
  radiusClamp: { min: 0.38, max: 3.8 },
};

Deno.test("drawMassArchitectureParams: always returns one of the configured modes", () => {
  const rng = new RNG(1);
  for (let i = 0; i < 200; i++) {
    const { mu, sigma } = drawMassArchitectureParams(rng, CFG);
    const match = CFG.hyperModes.some((m) => m.mu === mu && m.sigma === sigma);
    assert(match, `(${mu}, ${sigma}) did not match any configured mode`);
  }
});

Deno.test("drawMassArchitectureParams: deterministic for a fixed seed", () => {
  const a = drawMassArchitectureParams(new RNG(7), CFG);
  const b = drawMassArchitectureParams(new RNG(7), CFG);
  assertEquals(a, b);
});

Deno.test("buildRadiusChain: first entry equals r0 (within clamp)", () => {
  const rng = new RNG(3);
  const chain = buildRadiusChain(rng, 1.0, 0, 0.01, 5, {
    min: 0.1,
    max: 10,
  });
  assertAlmostEquals(chain[0], 1.0, 1e-9);
  assertEquals(chain.length, 5);
});

Deno.test("buildRadiusChain: mu=0, sigma=0 gives a constant chain", () => {
  const rng = new RNG(4);
  const chain = buildRadiusChain(rng, 0.8, 0, 0, 6, { min: 0.01, max: 100 });
  for (const r of chain) assertAlmostEquals(r, 0.8, 1e-9);
});

Deno.test("buildRadiusChain: every value stays within the clamp band", () => {
  const rng = new RNG(5);
  const clamp = { min: 0.38, max: 3.8 };
  const chain = buildRadiusChain(rng, 1.0, 0, 2.0, 50, clamp);
  for (const r of chain) {
    assert(
      r >= clamp.min && r <= clamp.max,
      `${r} outside [${clamp.min}, ${clamp.max}]`,
    );
  }
});

Deno.test("buildRadiusChain: large positive mu produces a monotonically increasing unclamped chain", () => {
  const rng = new RNG(6);
  const chain = buildRadiusChain(rng, 0.5, 1.0, 0, 4, {
    min: 0.001,
    max: 1000,
  });
  for (let i = 1; i < chain.length; i++) {
    assert(
      chain[i] > chain[i - 1],
      `chain not increasing at index ${i}: ${chain}`,
    );
  }
});
