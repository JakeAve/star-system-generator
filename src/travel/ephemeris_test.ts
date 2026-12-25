import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertThrows,
} from "@std/assert";
import { createEphemeris, type Place } from "./ephemeris.ts";
import { lagrangePointStates } from "./index.ts";
import { computeOrbit } from "../orbit/index.ts";
import { generateSolarSystem } from "../core/generator.ts";

const system = generateSolarSystem({ seed: 1 });
const eph = createEphemeris(system);
const planet = system.objects.find((o) => o.moons.length > 0) ??
  system.objects[0];
const body = (id: string): Place => ({ kind: "body", id });

Deno.test("body: the star is the origin; a planet is on its orbit and moves", () => {
  const star = eph.at(body(system.star.id), 77);
  assert(star.x === 0 && star.y === 0);
  const p0 = eph.at(body(planet.id), 0);
  const r = Math.hypot(p0.x, p0.y);
  const a = planet.orbitRadius;
  assert(r >= a * (1 - planet.eccentricity) - 1e-9);
  assert(r <= a * (1 + planet.eccentricity) + 1e-9);
  const pHalf = eph.at(body(planet.id), planet.orbitPeriod / 2);
  assert(Math.hypot(pHalf.x - p0.x, pHalf.y - p0.y) > a);
  // A full period later it is back where it started.
  const pFull = eph.at(body(planet.id), planet.orbitPeriod);
  assertAlmostEquals(pFull.x, p0.x, 1e-9);
  assertAlmostEquals(pFull.y, p0.y, 1e-9);
});

Deno.test("body: a moon is its planet's position plus its own orbit", () => {
  const withMoon = system.objects.find((o) => o.moons.length > 0);
  if (!withMoon) throw new Error("seed 1 is expected to have a moon");
  const moon = withMoon.moons[0];
  for (const day of [0, 10, 500.5]) {
    const m = eph.at(body(moon.id), day);
    const p = eph.at(body(withMoon.id), day);
    const d = Math.hypot(m.x - p.x, m.y - p.y);
    assert(d >= moon.orbitRadius * (1 - moon.eccentricity) - 1e-12);
    assert(d <= moon.orbitRadius * (1 + moon.eccentricity) + 1e-12);
  }
});

Deno.test("body: a zero or missing period in old data still gives a finite position", () => {
  const old = structuredClone(system);
  old.objects[0].orbitPeriod = 0;
  const p = createEphemeris(old).at(body(old.objects[0].id), 5);
  assert(Number.isFinite(p.x) && Number.isFinite(p.y));
});

Deno.test("orbit: star anchor at day 0 sits at phase0 on the circle", () => {
  const pos = eph.at({
    kind: "orbit",
    bodyId: system.star.id,
    orbitRadiusAu: 1.5,
    phase0: 0.25,
  }, 0);
  assertAlmostEquals(pos.x, 0, 1e-9);
  assertAlmostEquals(pos.y, 1.5, 1e-9);
});

Deno.test("orbit: period agrees with computeOrbit — half a period is the antipode", () => {
  const place = {
    kind: "orbit" as const,
    bodyId: system.star.id,
    orbitRadiusAu: 2,
    phase0: 0,
  };
  const r = computeOrbit(system.star, { value: 2, unit: "AU" }, system);
  if (!r.applicable) throw new Error("star orbit must be applicable");
  const p0 = eph.at(place, 0);
  const pHalf = eph.at(place, r.periodDays / 2);
  assertAlmostEquals(pHalf.x, -p0.x, 1e-6);
  assertAlmostEquals(pHalf.y, -p0.y, 1e-6);
});

Deno.test("orbit: planet anchor rides the moving planet", () => {
  const rAu = 0.005;
  const day = 40;
  const p1 = eph.at({
    kind: "orbit",
    bodyId: planet.id,
    orbitRadiusAu: rAu,
    phase0: 0,
  }, day);
  const pl = eph.at(body(planet.id), day);
  assertAlmostEquals(Math.hypot(p1.x - pl.x, p1.y - pl.y), rAu, 1e-9);
});

Deno.test("orbit: moon anchor resolves the moon→planet→star chain", () => {
  const withMoon = system.objects.find((o) => o.moons.length > 0);
  if (!withMoon) throw new Error("seed 1 is expected to have a moon");
  const moon = withMoon.moons[0];
  const rAu = 0.0002;
  const pos = eph.at({
    kind: "orbit",
    bodyId: moon.id,
    orbitRadiusAu: rAu,
    phase0: 0.5,
  }, 10);
  const moonPos = eph.at(body(moon.id), 10);
  assertAlmostEquals(
    Math.hypot(pos.x - moonPos.x, pos.y - moonPos.y),
    rAu,
    1e-12,
  );
});

Deno.test("orbit: radius 0 is the body itself", () => {
  const zero = eph.at({
    kind: "orbit",
    bodyId: planet.id,
    orbitRadiusAu: 0,
    phase0: 0.3,
  }, 40);
  const pl = eph.at(body(planet.id), 40);
  assert(zero.x === pl.x && zero.y === pl.y);
});

Deno.test("lagrange: exact agreement with lagrangePointStates", () => {
  const day = 123;
  const states = lagrangePointStates(system, planet.id, day);
  for (const s of states) {
    const pos = eph.at({
      kind: "lagrange",
      bodyId: planet.id,
      point: s.point,
    }, day);
    assertAlmostEquals(pos.x, s.x, 1e-12);
    assertAlmostEquals(pos.y, s.y, 1e-12);
  }
});

Deno.test("lagrange: a moon's points are heliocentric — its planet plus the planet-relative state", () => {
  const withMoon = system.objects.find((o) => o.moons.length > 0);
  if (!withMoon) throw new Error("seed 1 is expected to have a moon");
  const moon = withMoon.moons[0];
  const day = 31;
  const p = eph.at(body(withMoon.id), day);
  for (const s of lagrangePointStates(system, moon.id, day)) {
    const pos = eph.at(
      { kind: "lagrange", bodyId: moon.id, point: s.point },
      day,
    );
    assertAlmostEquals(pos.x, p.x + s.x, 1e-12);
    assertAlmostEquals(pos.y, p.y + s.y, 1e-12);
  }
});

Deno.test("unknown body throws for every kind; the star has no Lagrange points", () => {
  const places: Place[] = [
    { kind: "body", id: "nope" },
    { kind: "orbit", bodyId: "nope", orbitRadiusAu: 1, phase0: 0 },
    { kind: "lagrange", bodyId: "nope", point: "L4" },
  ];
  for (const place of places) {
    assertThrows(() => eph.at(place, 0), Error, "unknown body");
  }
  assertThrows(
    () => eph.at({ kind: "lagrange", bodyId: system.star.id, point: "L1" }, 0),
    Error,
    "no Lagrange points",
  );
});

Deno.test("tryAt: equals at for every place kind on a known star, planet and moon", () => {
  const moon = planet.moons[0];
  const places: Place[] = [
    body(system.star.id),
    body(planet.id),
    body(moon.id),
    { kind: "orbit", bodyId: system.star.id, orbitRadiusAu: 0.5, phase0: 0.2 },
    { kind: "orbit", bodyId: planet.id, orbitRadiusAu: 0.01, phase0: 0.7 },
    { kind: "orbit", bodyId: moon.id, orbitRadiusAu: 0.0001, phase0: 0 },
    { kind: "lagrange", bodyId: planet.id, point: "L4" },
    { kind: "lagrange", bodyId: moon.id, point: "L1" },
  ];
  for (const place of places) {
    for (const day of [0, 123.4]) {
      assertEquals(eph.tryAt(place, day), eph.at(place, day));
    }
  }
});

Deno.test("tryAt: null for an unknown body in every kind; a star's Lagrange point still throws", () => {
  const places: Place[] = [
    { kind: "body", id: "nope" },
    { kind: "orbit", bodyId: "nope", orbitRadiusAu: 1, phase0: 0 },
    { kind: "lagrange", bodyId: "nope", point: "L4" },
  ];
  for (const place of places) assertEquals(eph.tryAt(place, 0), null);
  assertThrows(
    () =>
      eph.tryAt({ kind: "lagrange", bodyId: system.star.id, point: "L1" }, 0),
    Error,
    "no Lagrange points",
  );
});

// What moverPosition (removed) returned for the same inputs, captured from
// 0.29.0 before it was deleted. Seed 18: obj_5 is an eccentric planet, obj_6
// its moon. A radius-0 "orbit" was how a consumer asked for a body's position.
type Captured = [
  state: Extract<Place, { kind: "orbit" | "lagrange" }>,
  day: number,
  x: number,
  y: number,
];

function assertMatchesCaptured(
  sys: ReturnType<typeof generateSolarSystem>,
  rows: Captured[],
) {
  const e = createEphemeris(sys);
  for (const [state, day, x, y] of rows) {
    const got = e.at(state, day);
    const label = `${JSON.stringify(state)} @ ${day}`;
    assertAlmostEquals(got.x, x, 1e-12, label);
    assertAlmostEquals(got.y, y, 1e-12, label);
    if (state.kind === "orbit" && state.orbitRadiusAu === 0) {
      const asBody = e.at(body(state.bodyId), day);
      assertAlmostEquals(asBody.x, x, 1e-12, label);
      assertAlmostEquals(asBody.y, y, 1e-12, label);
    }
  }
}

// deno-fmt-ignore
const CAPTURED: Captured[] = [
  [{"kind": "orbit", "bodyId": "obj_5", "orbitRadiusAu": 0, "phase0": 0}, 0, -0.4217932445775642, 0.025197039039159763],
  [{"kind": "orbit", "bodyId": "obj_6", "orbitRadiusAu": 0, "phase0": 0}, 0, -0.4227355383671999, 0.024844734605446613],
  [{"kind": "orbit", "bodyId": "obj_1", "orbitRadiusAu": 0, "phase0": 0}, 0, 0, 0],
  [{"kind": "orbit", "bodyId": "obj_1", "orbitRadiusAu": 1.5, "phase0": 0.25}, 0, 9.184850993605148e-17, 1.5],
  [{"kind": "orbit", "bodyId": "obj_5", "orbitRadiusAu": 0.005, "phase0": 0.1}, 0, -0.41774815960568945, 0.02813596530062213],
  [{"kind": "orbit", "bodyId": "obj_6", "orbitRadiusAu": 0.0002, "phase0": 0.5}, 0, -0.4229355383671999, 0.024844734605446613],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L1"}, 0, -0.39715672417336506, 0.023725305258701923],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L1"}, 0, -0.4227331918539848, 0.0248456119188902],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L2"}, 0, -0.44642976498176334, 0.026668772819617298],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L2"}, 0, -0.422737884880415, 0.024843857292003026],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L3"}, 0, 0.20670394963062422, -0.31784426005140487],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L3"}, 0, -0.4208509508133929, 0.025549343463352272],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L4"}, 0, -0.37370914586121795, -0.28790478803284425],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L4"}, 0, -0.42195928688292056, 0.024204836462650342],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L5"}, 0, -0.14591784072964004, 0.2926591400737767],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L5"}, 0, -0.4225694960618435, 0.025836937181956038],
  [{"kind": "orbit", "bodyId": "obj_5", "orbitRadiusAu": 0, "phase0": 0}, 123.5, -0.3959439625263389, -0.25084957307085176],
  [{"kind": "orbit", "bodyId": "obj_6", "orbitRadiusAu": 0, "phase0": 0}, 123.5, -0.39500166873670317, -0.25049726863713867],
  [{"kind": "orbit", "bodyId": "obj_1", "orbitRadiusAu": 0, "phase0": 0}, 123.5, 0, 0],
  [{"kind": "orbit", "bodyId": "obj_1", "orbitRadiusAu": 1.5, "phase0": 0.25}, 123.5, -1.191553783288498, 0.9111528859257745],
  [{"kind": "orbit", "bodyId": "obj_5", "orbitRadiusAu": 0.005, "phase0": 0.1}, 123.5, -0.398437094121258, -0.25518365830887096],
  [{"kind": "orbit", "bodyId": "obj_6", "orbitRadiusAu": 0.0002, "phase0": 0.5}, 123.5, -0.394801669592082, -0.25049785357372684],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L1"}, 123.5, -0.3728172727628052, -0.23619770108192473],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L1"}, 123.5, -0.3950040152499183, -0.25049814595058223],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L2"}, 123.5, -0.4190706522898725, -0.26550144505977885],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L2"}, 123.5, -0.39499932222348805, -0.25049639132369506],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L3"}, 123.5, 0.29612627589498686, 0.03913357411112081],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L3"}, 123.5, -0.39688625629051016, -0.25120187749504425],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L4"}, 123.5, -0.157244794770579, -0.4344663502895665],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L4"}, 123.5, -0.3957779202209825, -0.24985737049434234],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L5"}, 123.5, -0.40468225823013804, 0.0721438870648716],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L5"}, 123.5, -0.3951677110420596, -0.2514894712136481],
];

// The same system with the planet and moon retrograde and the moon eccentric.
// deno-fmt-ignore
const CAPTURED_RETROGRADE: Captured[] = [
  [{"kind": "orbit", "bodyId": "obj_5", "orbitRadiusAu": 0, "phase0": 0}, 123.5, -0.2047253765599989, 0.27229598425582335],
  [{"kind": "orbit", "bodyId": "obj_6", "orbitRadiusAu": 0, "phase0": 0}, 123.5, -0.2041754336417591, 0.2730865414612212],
  [{"kind": "orbit", "bodyId": "obj_1", "orbitRadiusAu": 0, "phase0": 0}, 123.5, 0, 0],
  [{"kind": "orbit", "bodyId": "obj_1", "orbitRadiusAu": 1.5, "phase0": 0.25}, 123.5, -1.191553783288498, 0.9111528859257745],
  [{"kind": "orbit", "bodyId": "obj_5", "orbitRadiusAu": 0.005, "phase0": 0.1}, 123.5, -0.207218508154918, 0.26796189901780415],
  [{"kind": "orbit", "bodyId": "obj_6", "orbitRadiusAu": 0.0002, "phase0": 0.5}, 123.5, -0.20397543449713798, 0.273085956524633],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L1"}, 123.5, -0.19276757263184677, 0.2563914488979402],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L1"}, 123.5, -0.2041768031173297, 0.273084572804577],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L2"}, 123.5, -0.2166831804881517, 0.2882005196137063],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L2"}, 123.5, -0.20417406416618852, 0.27308851011786545],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L3"}, 123.5, -0.06783995863116743, -0.44328647636556645],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L3"}, 123.5, -0.2059144367401205, 0.272408825154416],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L4"}, 123.5, 0.23488193443764993, 0.16377679913720916],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L4"}, 123.5, -0.20414658518362874, 0.2718910928044986],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L5"}, 123.5, -0.4324430008514533, -0.022145380537446246],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L5"}, 123.5, -0.2050041188108364, 0.273489168408564],
  [{"kind": "orbit", "bodyId": "obj_5", "orbitRadiusAu": 0, "phase0": 0}, 4000, -0.39119981877633636, 0.09978779436073532],
  [{"kind": "orbit", "bodyId": "obj_6", "orbitRadiusAu": 0, "phase0": 0}, 4000, -0.39238887898859065, 0.09990063526237483],
  [{"kind": "orbit", "bodyId": "obj_1", "orbitRadiusAu": 0, "phase0": 0}, 4000, 0, 0],
  [{"kind": "orbit", "bodyId": "obj_1", "orbitRadiusAu": 1.5, "phase0": 0.25}, 4000, 1.490372367226541, -0.1696767721509233],
  [{"kind": "orbit", "bodyId": "obj_5", "orbitRadiusAu": 0.005, "phase0": 0.1}, 4000, -0.3960242637104674, 0.10110108453336952],
  [{"kind": "orbit", "bodyId": "obj_6", "orbitRadiusAu": 0.0002, "phase0": 0.5}, 4000, -0.39247488014285997, 0.09972007003464717],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L1"}, 4000, -0.3683502296913933, 0.09395928936815193],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L1"}, 4000, -0.39238591797416783, 0.09990035426437845],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L2"}, 4000, -0.4140494078612794, 0.10561629935331868],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L2"}, 4000, -0.39239184000301347, 0.09990091626037123],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L3"}, 4000, 0.14218997301539707, -0.3742624735993378],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L3"}, 4000, -0.39064987587295874, 0.10057835154476996],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L4"}, 4000, -0.042602556849474116, 0.3044557614420308],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L4"}, 4000, -0.39217747232980665, 0.10065548997821512],
  [{"kind": "lagrange", "bodyId": "obj_5", "point": "L5"}, 4000, -0.40717213173014877, -0.22724189983841542],
  [{"kind": "lagrange", "bodyId": "obj_6", "point": "L5"}, 4000, -0.3918229784189954, 0.09912431177830869],
];

Deno.test("matches what moverPosition gave: planet, moon, star, orbit places and every L-point", () => {
  assertMatchesCaptured(generateSolarSystem({ seed: 18 }), CAPTURED);
});

Deno.test("matches what moverPosition gave for a retrograde planet and an eccentric retrograde moon", () => {
  const retro = generateSolarSystem({ seed: 18 });
  const p = retro.objects.find((o) => o.moons.length > 0)!;
  p.retrograde = true;
  p.moons[0].eccentricity = 0.3;
  p.moons[0].retrograde = true;
  assertMatchesCaptured(retro, CAPTURED_RETROGRADE);
});
