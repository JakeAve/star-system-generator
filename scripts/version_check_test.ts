import { assertEquals, assertMatch, assertThrows } from "@std/assert";
import { versionProblem } from "./version_check.ts";

const at = (version: string, extra = {}) => ({ version, ...extra });

Deno.test("versionProblem: package code needs a higher version", () => {
  const code = ["src/core/rng.ts"];
  assertMatch(
    versionProblem(at("0.9.0"), at("0.9.0"), code)!,
    /src\/core\/rng\.ts/,
  );
  assertEquals(versionProblem(at("0.9.0"), at("0.10.0"), code), null);
  assertEquals(versionProblem(at("0.9.9"), at("1.0.0"), code), null);
  assertMatch(versionProblem(at("0.10.0"), at("0.9.9"), code)!, /down/);
});

Deno.test("versionProblem: files users never get need no bump", () => {
  const files = [
    "README.md",
    "app/2d.html",
    "src/core/rng_test.ts",
    "src/orrery-2d/testing/fake-dom.ts",
  ];
  assertEquals(versionProblem(at("0.9.0"), at("0.9.0"), files), null);
});

Deno.test("versionProblem: a changed entry point needs a bump", () => {
  const before = at("0.9.0", { exports: { ".": "./mod.ts" } });
  const after = at("0.9.0", { exports: {} });
  assertMatch(versionProblem(before, after, ["deno.json"])!, /exports/);
});

Deno.test("versionProblem: rejects a version it cannot compare", () => {
  assertThrows(() => versionProblem(at("0.9.0"), at("0.10.0-beta"), []));
});
