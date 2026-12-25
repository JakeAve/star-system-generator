// src/travel/ephemeris.ts — where anything is on a given day. The one copy of
// the position maths: the 2D engine, routing consumers and game entities
// (stations, probes) all read it from here.
import type { CelestialObject, SolarSystem } from "../core/types.ts";
import { ObjectType } from "../core/types.ts";
import { type KeplerOrbit, positionOnOrbit } from "../core/kinematics.ts";
import { auToM, muBody, muStar } from "./units.ts";
import { lagrangeOrbit } from "./index.ts";
import type { LagrangePoint } from "./index.ts";

/** Something with a position that follows from the system and the day. */
export type Place =
  /** A star, planet, moon or minor body of the system. */
  | { kind: "body"; id: string }
  /** A circular prograde satellite of `bodyId` (star, planet or moon);
   *  `phase0` is its 0..1 phase at day 0. */
  | { kind: "orbit"; bodyId: string; orbitRadiusAu: number; phase0: number }
  /** A Lagrange point of `bodyId` (planet or moon), co-rotating with it. */
  | { kind: "lagrange"; bodyId: string; point: LagrangePoint };

/** Positions in a system by day. See {@link createEphemeris}. */
export interface Ephemeris {
  /** Heliocentric orbital-plane position (AU, star at the origin) of `place`
   *  at simulation day `day`. Throws for an unknown body id, and for a
   *  Lagrange point of the star. */
  at(place: Place, day: number): { x: number; y: number };
  /** {@link Ephemeris.at}, but `null` when `place` names a body the system
   *  does not have. Anything else `at` throws for (a Lagrange point of the
   *  star) still throws. */
  tryAt(place: Place, day: number): { x: number; y: number } | null;
}

const SECONDS_PER_DAY = 86_400;

/** Circular-orbit period in days around a body of the given mu (m³/s²). */
export function orbitPeriodDays(mu: number, orbitRadiusAu: number): number {
  const rM = auToM(orbitRadiusAu);
  return (2 * Math.PI * Math.sqrt(rM ** 3 / mu)) / SECONDS_PER_DAY;
}

/** Gravitational parameter of the central body, normalizing the unit split. */
function centralMu(body: CelestialObject): number {
  return body.type === ObjectType.Star ? muStar(body.mass) : muBody(body.mass);
}

interface Entry {
  obj: CelestialObject;
  parent: Entry | null; // null = orbits the star (or IS the star)
}

/**
 * Index `system` once and return its position function. `at` does no lookup
 * work beyond a map read, so call it as often as every frame. The ephemeris
 * reads the system it was given: make a new one when the system changes.
 */
export function createEphemeris(system: SolarSystem): Ephemeris {
  const index = new Map<string, Entry>();
  index.set(system.star.id, { obj: system.star, parent: null });
  for (const o of system.objects) {
    const entry: Entry = { obj: o, parent: null };
    index.set(o.id, entry);
    for (const m of o.moons) index.set(m.id, { obj: m, parent: entry });
  }
  const lagrangeOrbits = new Map<string, KeplerOrbit>();

  function entryOf(id: string): Entry {
    const entry = index.get(id);
    if (!entry) throw new Error(`createEphemeris: unknown body: ${id}`);
    return entry;
  }

  function bodyAt(entry: Entry, day: number): { x: number; y: number } {
    if (entry.obj.type === ObjectType.Star) return { x: 0, y: 0 };
    const own = positionOnOrbit(entry.obj, day);
    if (!entry.parent) return own;
    const p = bodyAt(entry.parent, day);
    return { x: p.x + own.x, y: p.y + own.y };
  }

  function at(place: Place, day: number): { x: number; y: number } {
    switch (place.kind) {
      case "body":
        return bodyAt(entryOf(place.id), day);
      case "orbit": {
        const entry = entryOf(place.bodyId);
        const anchor = bodyAt(entry, day);
        if (place.orbitRadiusAu === 0) return anchor;
        const period = orbitPeriodDays(
          centralMu(entry.obj),
          place.orbitRadiusAu,
        );
        const theta = 2 * Math.PI *
          (((place.phase0 + day / period) % 1 + 1) % 1);
        return {
          x: anchor.x + place.orbitRadiusAu * Math.cos(theta),
          y: anchor.y + place.orbitRadiusAu * Math.sin(theta),
        };
      }
      case "lagrange": {
        const entry = entryOf(place.bodyId);
        const key = `${place.point}:${place.bodyId}`;
        let orbit = lagrangeOrbits.get(key);
        if (!orbit) {
          const o = lagrangeOrbit(
            entry.obj,
            entry.parent?.obj ?? system.star,
            place.point,
          );
          orbit = {
            ...o,
            orbitRadius: o.orbitRadiusAu,
            orbitPeriod: o.orbitPeriodDays,
          };
          lagrangeOrbits.set(key, orbit);
        }
        // The L-point orbits what its body orbits: a moon's are
        // planet-relative, so add the planet to make them heliocentric.
        const s = positionOnOrbit(orbit, day);
        if (!entry.parent) return s;
        const p = bodyAt(entry.parent, day);
        return { x: p.x + s.x, y: p.y + s.y };
      }
    }
  }

  return {
    at,
    tryAt(place, day) {
      const id = place.kind === "body" ? place.id : place.bodyId;
      return index.has(id) ? at(place, day) : null;
    },
  };
}
