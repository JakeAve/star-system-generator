// src/travel/movers.ts — position-over-time for game entities (stations,
// future probes). A mover derives its position from an anchor + the clock;
// this is the single source of truth the orrery's setMovers rendering and
// any consumer-side logic must share.
import type { CelestialObject, SolarSystem } from "../core/types.ts";
import { ObjectType } from "../core/types.ts";
import { eccentricAngleAtTime, orbitPosition } from "../core/kinematics.ts";
import { auToM, muBody, muStar } from "./units.ts";
import { lagrangePointStates } from "./index.ts";
import type { LagrangePoint } from "./index.ts";
import type { Route } from "./types.ts";

/** How a mover derives its position from an anchor + the sim clock. */
export type MoverState =
  | { kind: "orbit"; bodyId: string; orbitRadiusAu: number; phase0: number }
  | { kind: "lagrange"; bodyId: string; point: LagrangePoint }
  /** Reserved: a craft on a computed transfer route. Not implemented yet. */
  | { kind: "route"; route: Route };

const SECONDS_PER_DAY = 86_400;

/** Circular-orbit period in days around a body of the given mu (m³/s²). */
export function orbitPeriodDays(mu: number, orbitRadiusAu: number): number {
  const rM = auToM(orbitRadiusAu);
  return (2 * Math.PI * Math.sqrt(rM ** 3 / mu)) / SECONDS_PER_DAY;
}

interface Entry {
  obj: CelestialObject;
  parent: CelestialObject | null; // null = orbits the star (or IS the star)
}

function indexSystem(system: SolarSystem): Map<string, Entry> {
  const map = new Map<string, Entry>();
  map.set(system.star.id, { obj: system.star, parent: null });
  for (const o of system.objects) {
    map.set(o.id, { obj: o, parent: null });
    for (const m of o.moons) map.set(m.id, { obj: m, parent: o });
  }
  return map;
}

/** A body's heliocentric orbital-plane position (AU) at atDay. Star = origin. */
function bodyPositionAu(
  entry: Entry,
  index: Map<string, Entry>,
  atDay: number,
): { x: number; y: number } {
  const o = entry.obj;
  if (o.type === ObjectType.Star) return { x: 0, y: 0 };
  const a = o.orbitRadius;
  const e = Math.min(Math.max(o.eccentricity, 0), 0.999);
  const b = a * Math.sqrt(1 - e * e);
  const c = a * e;
  const E = eccentricAngleAtTime(
    o.orbitalPhase * 2 * Math.PI,
    o.orbitPeriod,
    atDay,
    e,
    o.retrograde,
  );
  const own = orbitPosition(a, b, c, E, o.periapsisAngle);
  if (!entry.parent) return own;
  const parentEntry = index.get(entry.parent.id)!;
  const p = bodyPositionAu(parentEntry, index, atDay);
  return { x: p.x + own.x, y: p.y + own.y };
}

/** Gravitational parameter of the central body, normalizing the unit split. */
function centralMu(body: CelestialObject): number {
  return body.type === ObjectType.Star ? muStar(body.mass) : muBody(body.mass);
}

/**
 * A mover's heliocentric orbital-plane position (AU) at simulation day atDay.
 * - orbit: circular prograde satellite of bodyId (star, planet, or moon —
 *   moon anchors resolve the moon→planet→star chain).
 * - lagrange: delegates to lagrangePointStates (co-rotates with the parent).
 * - route: reserved; throws until the probes feature lands.
 * Throws for unknown body ids.
 */
export function moverPosition(
  system: SolarSystem,
  state: MoverState,
  atDay: number,
): { x: number; y: number } {
  switch (state.kind) {
    case "orbit": {
      const index = indexSystem(system);
      const entry = index.get(state.bodyId);
      if (!entry) {
        throw new Error(`moverPosition: unknown body: ${state.bodyId}`);
      }
      const anchor = bodyPositionAu(entry, index, atDay);
      if (state.orbitRadiusAu === 0) return anchor;
      const period = orbitPeriodDays(centralMu(entry.obj), state.orbitRadiusAu);
      const theta = 2 * Math.PI *
        (((state.phase0 + atDay / period) % 1 + 1) % 1);
      return {
        x: anchor.x + state.orbitRadiusAu * Math.cos(theta),
        y: anchor.y + state.orbitRadiusAu * Math.sin(theta),
      };
    }
    case "lagrange": {
      const s = lagrangePointStates(system, state.bodyId, atDay)
        .find((p) => p.point === state.point);
      if (!s) {
        throw new Error(
          `moverPosition: no lagrange points for body: ${state.bodyId}`,
        );
      }
      // Moon parents return planet-relative positions; make them heliocentric.
      const index = indexSystem(system);
      const entry = index.get(state.bodyId)!;
      if (entry.parent) {
        const p = bodyPositionAu(
          index.get(entry.parent.id)!,
          index,
          atDay,
        );
        return { x: p.x + s.x, y: p.y + s.y };
      }
      return { x: s.x, y: s.y };
    }
    case "route":
      throw new Error("moverPosition: route movers are not implemented yet");
  }
}
