import { ClimateClass } from "../../core/types.ts";
import { zoomT } from "./reveal.ts";
import { seedFromId } from "./rng.ts";
import { createGeometryCache } from "./geometryCache.ts";
import {
  buildTerrestrialGeometry,
  drawTerrestrial,
  type TerrestrialGeometry,
} from "./terrestrial.ts";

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

// Fallback for body types not yet migrated to their own render module —
// shrinks as later tasks add branches, and is replaced by plain defaults
// once every real ObjectType/MoonRegime is handled.
const FALLBACK_COLORS: Record<string, string> = {
  gasGiant: "#d4874e",
  iceGiant: "#6ab0d4",
  dwarfPlanet: "#7090b0",
  asteroid: "#555555",
  moon: "#aaaaaa",
  comet: "#88aacc",
  subNeptune: "#7fb7c4",
};
const FALLBACK_BORDERS: Record<string, string> = {
  gasGiant: "#a05828",
  iceGiant: "#3a7090",
  dwarfPlanet: "#405070",
  asteroid: "#333333",
  moon: "#777777",
  comet: "#557799",
  subNeptune: "#4f8893",
};

const terrestrialCache = createGeometryCache<TerrestrialGeometry>();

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
  const t = zoomT(camScale, body.visualR);

  if (body.type === "rockyPlanet" || body.type === "superEarth") {
    const climate = getClimate(body);
    const geom = terrestrialCache.getOrBuild(
      body.id,
      () => buildTerrestrialGeometry(seedFromId(body.id), climate),
    );
    drawTerrestrial(ctx, body.worldX, body.worldY, r, climate, geom, t);
    return;
  }

  ctx.beginPath();
  ctx.arc(body.worldX, body.worldY, r, 0, Math.PI * 2);
  ctx.fillStyle = FALLBACK_COLORS[body.type] ?? "#ffffff";
  ctx.fill();
  ctx.strokeStyle = FALLBACK_BORDERS[body.type] ?? "#888";
  ctx.lineWidth = 1 / camScale;
  ctx.stroke();
}

/** Clears every render module's per-body-id cache. Call from engine.ts's
 * clearScene() so a new system doesn't accumulate stale geometry for ids
 * that no longer exist. */
export function clearBodyDispatchCaches(): void {
  terrestrialCache.clear();
}
