import { assert, assertEquals } from "@std/assert";
import { pickGiantEvent } from "./giantEvents.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import { RNG } from "./rng.ts";
import { SpectralType } from "./types.ts";

Deno.test("pickGiantEvent: deterministic for a fixed seed", () => {
  const a = pickGiantEvent(new RNG(42), SpectralType.G, DEFAULT_CONFIG);
  const b = pickGiantEvent(new RNG(42), SpectralType.G, DEFAULT_CONFIG);
  assertEquals(a, b);
});

Deno.test("pickGiantEvent: M dwarfs never roll hotJupiter (weight 0)", () => {
  for (let seed = 0; seed < 500; seed++) {
    const event = pickGiantEvent(new RNG(seed), SpectralType.M, DEFAULT_CONFIG);
    assert(event !== "hotJupiter", `M dwarf rolled hotJupiter at seed ${seed}`);
  }
});

Deno.test("pickGiantEvent: M dwarfs never roll warmJupiter (weight 0)", () => {
  for (let seed = 0; seed < 500; seed++) {
    const event = pickGiantEvent(new RNG(seed), SpectralType.M, DEFAULT_CONFIG);
    assert(
      event !== "warmJupiter",
      `M dwarf rolled warmJupiter at seed ${seed}`,
    );
  }
});

Deno.test("pickGiantEvent: every outcome is reachable for a G-type star across many seeds", () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 2000; seed++) {
    seen.add(pickGiantEvent(new RNG(seed), SpectralType.G, DEFAULT_CONFIG));
  }
  for (
    const expected of [
      "none",
      "dynamicallyCold",
      "warmJupiter",
      "hotJupiter",
      "grandTack",
    ]
  ) {
    assert(
      seen.has(expected),
      `${expected} never rolled for G-type across 2000 seeds`,
    );
  }
});

Deno.test("pickGiantEvent: falls back to none if every weight is zero for a spectral type", () => {
  const cfg = structuredClone(DEFAULT_CONFIG);
  cfg.noneEventWeight = { M: 0, K: 0, G: 0, F: 0, A: 0, B: 0, O: 0 };
  for (
    const key of Object.keys(
      cfg.giantEvents,
    ) as (keyof typeof cfg.giantEvents)[]
  ) {
    cfg.giantEvents[key] = { ...cfg.giantEvents[key], weight: {} };
  }
  assertEquals(pickGiantEvent(new RNG(1), SpectralType.G, cfg), "none");
});
