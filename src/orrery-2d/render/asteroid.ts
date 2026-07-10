import { Resource, type ResourceDeposit } from "../../core/types.ts";
import { mulberry32 } from "./rng.ts";
import { hexToRgb, rgbToCss, tint } from "./color.ts";
import {
  buildIrregularPolygon,
  buildSeededBlobs,
  type PolygonVertex,
  type SeededBlob,
} from "./features.ts";
import { revealAlpha } from "./reveal.ts";

export type AsteroidComposition = "metallic" | "stony" | "carbonaceous";

const COMPOSITION_ORDER: AsteroidComposition[] = [
  "metallic",
  "stony",
  "carbonaceous",
];
const COMPOSITION_RESOURCES: Record<AsteroidComposition, Resource[]> = {
  metallic: [Resource.Metals, Resource.HeavyMetals],
  stony: [Resource.Silicates],
  carbonaceous: [Resource.Water, Resource.Organics, Resource.Volatiles],
};

/**
 * Composition family visible before the player's confidence mechanic
 * confirms abundance — a deliberate "prospect by eye" design call (see the
 * design spec's "Asteroids" section). Only the resource family leaks;
 * `abundance` (richness) stays fully hidden. Defaults to "stony" with no
 * deposits, and ties break in COMPOSITION_ORDER (metallic > stony >
 * carbonaceous).
 */
export function pickAsteroidComposition(
  deposits: ResourceDeposit[],
): AsteroidComposition {
  if (deposits.length === 0) {
    return "stony";
  }
  let best: AsteroidComposition = "stony";
  let bestSum = -1;
  for (const key of COMPOSITION_ORDER) {
    const resources = COMPOSITION_RESOURCES[key];
    const sum = deposits
      .filter((d) => resources.includes(d.resource))
      .reduce((s, d) => s + d.abundance, 0);
    if (sum > bestSum) {
      bestSum = sum;
      best = key;
    }
  }
  return best;
}

const COMPOSITION_HEX: Record<
  AsteroidComposition,
  { base: string; border: string }
> = {
  metallic: { base: "#a8a8ac", border: "#6c6c72" },
  stony: { base: "#8a7a63", border: "#5c4f3e" },
  carbonaceous: { base: "#3e3e46", border: "#22222a" },
};

export interface AsteroidGeometry {
  composition: AsteroidComposition;
  shape: PolygonVertex[];
  craters: SeededBlob[];
  facets: SeededBlob[];
  frost: SeededBlob[];
}

export function buildAsteroidGeometry(
  seed: number,
  deposits: ResourceDeposit[],
): AsteroidGeometry {
  const rand = mulberry32(seed);
  const composition = pickAsteroidComposition(deposits);
  const shape = buildIrregularPolygon(rand, 14, 1);
  const craters = buildSeededBlobs(
    rand,
    6,
    0.05,
    0.55,
    0.05,
    0.11,
    0.05,
    0.13,
    false,
  );
  const facets = composition === "metallic"
    ? buildSeededBlobs(rand, 3, 0.1, 0.45, 0.08, 0.14, 0.35, 0.18, false)
    : [];
  const frost = composition === "carbonaceous"
    ? buildSeededBlobs(rand, 5, 0.1, 0.6, 0.02, 0.035, 0.15, 0.14, false)
    : [];
  return { composition, shape, craters, facets, frost };
}

function polygonPath(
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

function terminator(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  strength: number,
): void {
  const grad = ctx.createRadialGradient(
    cx - r * 0.4,
    cy - r * 0.4,
    r * 0.05,
    cx,
    cy,
    r * 1.3,
  );
  grad.addColorStop(0, `rgba(255,255,255,${0.14 * strength})`);
  grad.addColorStop(0.23, "rgba(0,0,0,0)");
  grad.addColorStop(1, `rgba(0,0,0,${0.6 * (0.5 + 0.5 * strength)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
}

/**
 * Draws one asteroid's irregular silhouette, craters, and composition-
 * specific detail (facets for metallic, frost for carbonaceous). `t` is
 * this body's zoom-in progress. `extraTint` (default 0, brightness units)
 * lets moon regimes moonlet/irregular reuse this exact function with a
 * climate-driven tint layered on top — see moons.ts.
 *
 * `camScale` is required because every `ctx.lineWidth` value here is set
 * in WORLD units, which the ambient canvas transform multiplies by
 * `camScale` before anything reaches the screen — see terrestrial.ts's
 * `drawTerrestrial` doc comment for the full explanation (a fixed "0.4
 * minimum stroke width" becomes 200 screen pixels at camScale=500 if not
 * divided by camScale first).
 */
export function drawAsteroid(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  geom: AsteroidGeometry,
  t: number,
  camScale: number,
  extraTint = 0,
): void {
  const colors = COMPOSITION_HEX[geom.composition];
  const base = tint(hexToRgb(colors.base), extraTint);
  const border = tint(hexToRgb(colors.border), Math.round(extraTint * 0.6));

  ctx.save();
  polygonPath(ctx, cx, cy, geom.shape, r);
  ctx.clip();
  ctx.fillStyle = rgbToCss(base);
  ctx.fillRect(cx - r * 1.3, cy - r * 1.3, r * 2.6, r * 2.6);

  ctx.strokeStyle = rgbToCss(tint(base, -35));
  ctx.fillStyle = rgbToCss(tint(base, 15));
  for (const c of geom.craters) {
    const a = revealAlpha(t, c.threshold, 0.1);
    if (a <= 0.01) continue;
    const cx2 = cx + Math.cos(c.angle) * c.dist * r;
    const cy2 = cy + Math.sin(c.angle) * c.dist * r;
    ctx.globalAlpha = 0.5 * a;
    ctx.lineWidth = Math.max(0.4 / camScale, r * 0.03);
    ctx.beginPath();
    ctx.arc(cx2, cy2, c.size * r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.18 * a;
    ctx.beginPath();
    ctx.arc(cx2, cy2, c.size * r * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (geom.facets.length) {
    ctx.fillStyle = "#ffffff";
    for (const f of geom.facets) {
      const a = revealAlpha(t, f.threshold, 0.15);
      if (a <= 0.01) continue;
      const fx = cx + Math.cos(f.angle) * f.dist * r;
      const fy = cy + Math.sin(f.angle) * f.dist * r;
      ctx.globalAlpha = 0.35 * a;
      ctx.beginPath();
      ctx.arc(fx, fy, f.size * r * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (geom.frost.length) {
    ctx.fillStyle = "#cfeeff";
    for (const s of geom.frost) {
      const a = revealAlpha(t, s.threshold, 0.13);
      if (a <= 0.01) continue;
      const sx = cx + Math.cos(s.angle) * s.dist * r;
      const sy = cy + Math.sin(s.angle) * s.dist * r;
      ctx.globalAlpha = 0.7 * a;
      ctx.beginPath();
      ctx.arc(sx, sy, s.size * r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  terminator(ctx, cx, cy, r, 0.7 + 0.3 * t);
  ctx.restore();

  polygonPath(ctx, cx, cy, geom.shape, r);
  ctx.strokeStyle = rgbToCss(border);
  ctx.lineWidth = Math.max(1 / camScale, r * 0.04);
  ctx.stroke();
}
