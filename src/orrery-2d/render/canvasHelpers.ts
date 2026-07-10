import type { PolygonVertex } from "./features.ts";

/** Traces a seeded irregular-polygon silhouette as the current path (caller
 * clips/fills/strokes). Shared by asteroid.ts and comet.ts — both draw a
 * seeded irregular body outline via `buildIrregularPolygon` and previously
 * carried byte-identical copies of this function. */
export function polygonPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pts: PolygonVertex[],
  r: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const x = cx + Math.cos(pts[i].angle) * pts[i].r * r;
    const y = cy + Math.sin(pts[i].angle) * pts[i].r * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** Sunlit/shadowed terminator gradient shared by giants.ts and
 * subNeptune.ts — both drew byte-identical copies of this function (unlike
 * terrestrial.ts/dwarfPlanet.ts/asteroid.ts, which each need genuinely
 * different softness/warm-tint handling and are kept independent). */
export function terminator(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  strength: number,
  softness: number,
  warm: boolean,
): void {
  const innerStop = 0.15 + softness * 0.55;
  const hi = warm ? "255,200,150" : "255,255,255";
  const grad = ctx.createRadialGradient(
    cx - r * 0.4,
    cy - r * 0.4,
    r * 0.05,
    cx,
    cy,
    r * 1.3,
  );
  grad.addColorStop(0, `rgba(${hi},${0.14 * strength})`);
  grad.addColorStop(innerStop, "rgba(0,0,0,0)");
  grad.addColorStop(1, `rgba(0,0,0,${0.6 * (0.5 + 0.5 * strength)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
}
