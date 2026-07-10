import { assertEquals } from "@std/assert";
import { Resource } from "../../core/types.ts";
import { buildAsteroidGeometry, pickAsteroidComposition } from "./asteroid.ts";

Deno.test("pickAsteroidComposition: no deposits defaults to stony", () => {
  assertEquals(pickAsteroidComposition([]), "stony");
});

Deno.test("pickAsteroidComposition: a metals deposit picks metallic", () => {
  assertEquals(
    pickAsteroidComposition([{
      resource: Resource.Metals,
      abundance: 0.5,
      confidence: 0,
    }]),
    "metallic",
  );
});

Deno.test("pickAsteroidComposition: heavy metals also picks metallic", () => {
  assertEquals(
    pickAsteroidComposition([{
      resource: Resource.HeavyMetals,
      abundance: 0.3,
      confidence: 0,
    }]),
    "metallic",
  );
});

Deno.test("pickAsteroidComposition: silicates picks stony", () => {
  assertEquals(
    pickAsteroidComposition([{
      resource: Resource.Silicates,
      abundance: 0.4,
      confidence: 0,
    }]),
    "stony",
  );
});

Deno.test("pickAsteroidComposition: water/organics/volatiles picks carbonaceous", () => {
  assertEquals(
    pickAsteroidComposition([{
      resource: Resource.Water,
      abundance: 0.6,
      confidence: 0,
    }]),
    "carbonaceous",
  );
});

Deno.test("pickAsteroidComposition: higher total abundance wins across mixed deposits", () => {
  const deposits = [
    { resource: Resource.Silicates, abundance: 0.2, confidence: 0 },
    { resource: Resource.Metals, abundance: 0.1, confidence: 0 },
    { resource: Resource.HeavyMetals, abundance: 0.15, confidence: 0 },
  ];
  // metallic sum = 0.25 > stony sum = 0.2
  assertEquals(pickAsteroidComposition(deposits), "metallic");
});

Deno.test("pickAsteroidComposition: exact ties break toward metallic, then stony", () => {
  const tie = [
    { resource: Resource.Metals, abundance: 0.3, confidence: 0 },
    { resource: Resource.Silicates, abundance: 0.3, confidence: 0 },
  ];
  assertEquals(pickAsteroidComposition(tie), "metallic");
});

Deno.test("buildAsteroidGeometry: deterministic for the same seed+deposits", () => {
  const deposits = [{
    resource: Resource.Silicates,
    abundance: 0.4,
    confidence: 0,
  }];
  const a = buildAsteroidGeometry(5, deposits);
  const b = buildAsteroidGeometry(5, deposits);
  assertEquals(a, b);
});

Deno.test("buildAsteroidGeometry: only metallic composition gets facets", () => {
  const metallic = buildAsteroidGeometry(1, [{
    resource: Resource.Metals,
    abundance: 0.5,
    confidence: 0,
  }]);
  const stony = buildAsteroidGeometry(1, [{
    resource: Resource.Silicates,
    abundance: 0.5,
    confidence: 0,
  }]);
  if (metallic.facets.length === 0) {
    throw new Error("metallic should have facets");
  }
  assertEquals(stony.facets.length, 0);
});

Deno.test("buildAsteroidGeometry: only carbonaceous composition gets frost", () => {
  const carbonaceous = buildAsteroidGeometry(1, [{
    resource: Resource.Water,
    abundance: 0.5,
    confidence: 0,
  }]);
  const stony = buildAsteroidGeometry(1, [{
    resource: Resource.Silicates,
    abundance: 0.5,
    confidence: 0,
  }]);
  if (carbonaceous.frost.length === 0) {
    throw new Error("carbonaceous should have frost");
  }
  assertEquals(stony.frost.length, 0);
});
