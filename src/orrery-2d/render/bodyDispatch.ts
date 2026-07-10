import {
  ClimateClass,
  type MoonRegime,
  type ResourceDeposit,
  type RingSpec,
} from "../../core/types.ts";
import { zoomT } from "./reveal.ts";
import { seedFromId } from "./rng.ts";
import { createGeometryCache } from "./geometryCache.ts";
import {
  buildTerrestrialGeometry,
  drawTerrestrial,
  type TerrestrialGeometry,
} from "./terrestrial.ts";
import {
  buildGiantGeometry,
  drawGiant,
  type GiantGeometry,
  type GiantType,
} from "./giants.ts";
import {
  buildSubNeptuneGeometry,
  drawSubNeptune,
  type SubNeptuneGeometry,
} from "./subNeptune.ts";
import {
  type AsteroidGeometry,
  buildAsteroidGeometry,
  drawAsteroid,
} from "./asteroid.ts";
import {
  buildCometGeometry,
  cometCloseness,
  type CometGeometry,
  drawComet,
} from "./comet.ts";
import {
  buildDwarfGeometry,
  drawDwarfPlanet,
  type DwarfGeometry,
} from "./dwarfPlanet.ts";
import { MOON_CLIMATE_TINT, moonRenderKind } from "./moons.ts";

/** The subset of engine.ts's AnimObj this module needs. AnimObj already
 * satisfies this shape structurally — no adapter/cast required at the call
 * site in engine.ts. */
export interface DispatchBody {
  id: string;
  type: string;
  data: Record<string, unknown>;
  a: number;
  c: number;
  worldX: number;
  worldY: number;
  visualR: number;
}

const terrestrialCache = createGeometryCache<TerrestrialGeometry>();
const giantCache = createGeometryCache<GiantGeometry>();
const subNeptuneCache = createGeometryCache<SubNeptuneGeometry>();
const asteroidCache = createGeometryCache<AsteroidGeometry>();
const cometCache = createGeometryCache<CometGeometry>();
const dwarfCache = createGeometryCache<DwarfGeometry>();

function getClimate(body: DispatchBody): ClimateClass {
  return (body.data as { climateClass?: ClimateClass }).climateClass ??
    ClimateClass.Temperate;
}

/** Draws one body's fill + surface features + border at its current world
 * position. Does not draw the highlight ring or orbit — engine.ts still
 * owns those (camera/selection state, not body appearance). */
export function drawBody(
  ctx: CanvasRenderingContext2D,
  body: DispatchBody,
  camScale: number,
): void {
  const r = Math.max(2 / camScale, body.visualR);
  const t = body.type === "comet"
    ? cometCloseness(body.a, body.c, body.worldX, body.worldY)
    : zoomT(camScale, body.visualR);

  if (body.type === "rockyPlanet" || body.type === "superEarth") {
    const climate = getClimate(body);
    const geom = terrestrialCache.getOrBuild(
      body.id,
      () => buildTerrestrialGeometry(seedFromId(body.id), climate),
    );
    drawTerrestrial(
      ctx,
      body.worldX,
      body.worldY,
      r,
      climate,
      geom,
      t,
      camScale,
    );
    return;
  }

  if (body.type === "gasGiant" || body.type === "iceGiant") {
    const climate = getClimate(body);
    const geom = giantCache.getOrBuild(
      body.id,
      () => buildGiantGeometry(seedFromId(body.id), climate),
    );
    const rings = (body.data as { rings?: RingSpec }).rings;
    drawGiant(
      ctx,
      body.worldX,
      body.worldY,
      r,
      body.type as GiantType,
      climate,
      geom,
      t,
      rings,
      camScale,
    );
    return;
  }

  if (body.type === "subNeptune") {
    const climate = getClimate(body);
    const geom = subNeptuneCache.getOrBuild(
      body.id,
      () => buildSubNeptuneGeometry(seedFromId(body.id), climate),
    );
    drawSubNeptune(
      ctx,
      body.worldX,
      body.worldY,
      r,
      climate,
      geom,
      t,
      camScale,
    );
    return;
  }

  if (body.type === "asteroid") {
    const deposits = (body.data as { deposits?: ResourceDeposit[] }).deposits ??
      [];
    const geom = asteroidCache.getOrBuild(
      body.id,
      () => buildAsteroidGeometry(seedFromId(body.id), deposits),
    );
    drawAsteroid(ctx, body.worldX, body.worldY, r, geom, t, camScale);
    return;
  }

  if (body.type === "comet") {
    const geom = cometCache.getOrBuild(
      body.id,
      () => buildCometGeometry(seedFromId(body.id)),
    );
    drawComet(ctx, body.worldX, body.worldY, r, geom, t, camScale);
    return;
  }

  if (body.type === "dwarfPlanet") {
    const climate = getClimate(body);
    const geom = dwarfCache.getOrBuild(
      body.id,
      () => buildDwarfGeometry(seedFromId(body.id)),
    );
    drawDwarfPlanet(
      ctx,
      body.worldX,
      body.worldY,
      r,
      climate,
      geom,
      t,
      camScale,
    );
    return;
  }

  if (body.type === "moon") {
    const climate = getClimate(body);
    const regime = (body.data as { moonRegime?: MoonRegime }).moonRegime ??
      "regular";
    const kind = moonRenderKind(regime);

    if (kind === "terrestrial") {
      const geom = terrestrialCache.getOrBuild(
        body.id,
        () => buildTerrestrialGeometry(seedFromId(body.id), climate),
      );
      drawTerrestrial(
        ctx,
        body.worldX,
        body.worldY,
        r,
        climate,
        geom,
        t,
        camScale,
      );
      return;
    }
    if (kind === "dwarfStyle") {
      const geom = dwarfCache.getOrBuild(
        body.id,
        () => buildDwarfGeometry(seedFromId(body.id)),
      );
      drawDwarfPlanet(
        ctx,
        body.worldX,
        body.worldY,
        r,
        climate,
        geom,
        t,
        camScale,
      );
      return;
    }
    // asteroidMoonlet / asteroidIrregular
    const deposits = (body.data as { deposits?: ResourceDeposit[] }).deposits ??
      [];
    const geom = asteroidCache.getOrBuild(
      body.id,
      () => buildAsteroidGeometry(seedFromId(body.id), deposits),
    );
    drawAsteroid(
      ctx,
      body.worldX,
      body.worldY,
      r,
      geom,
      t,
      camScale,
      MOON_CLIMATE_TINT[climate],
    );
    return;
  }

  ctx.beginPath();
  ctx.arc(body.worldX, body.worldY, r, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#888";
  ctx.lineWidth = 1 / camScale;
  ctx.stroke();
}

/** Clears every render module's per-body-id cache. Call from engine.ts's
 * clearScene() so a new system doesn't accumulate stale geometry for ids
 * that no longer exist. */
export function clearBodyDispatchCaches(): void {
  terrestrialCache.clear();
  giantCache.clear();
  subNeptuneCache.clear();
  asteroidCache.clear();
  cometCache.clear();
  dwarfCache.clear();
}
