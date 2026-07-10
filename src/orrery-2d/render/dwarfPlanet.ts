import { ClimateClass } from "../../core/types.ts";
import { mulberry32 } from "./rng.ts";
import { hexToRgb, rgbToCss, tint } from "./color.ts";
import { buildSeededBlobs, type SeededBlob } from "./features.ts";
import { revealAlpha } from "./reveal.ts";

const BASE_HEX: Record<ClimateClass, string> = {
  [ClimateClass.Lava]: "#6a4838",
  [ClimateClass.Hot]: "#8a7458",
  [ClimateClass.Warm]: "#7c7460",
  [ClimateClass.Temperate]: "#8a8478",
  [ClimateClass.Frozen]: "#c8ccd0",
  [ClimateClass.None]: "#8a8478",
};
const BORDER_HEX: Record<ClimateClass, string> = {
  [ClimateClass.Lava]: "#3a2418",
  [ClimateClass.Hot]: "#544636",
  [ClimateClass.Warm]: "#4a4438",
  [ClimateClass.Temperate]: "#54504a",
  [ClimateClass.Frozen]: "#8a9298",
  [ClimateClass.None]: "#54504a",
};

export interface DwarfGeometry {
  craters: SeededBlob[];
  regio: { angle: number; dist: number; size: number; threshold: number };
}

/**
 * Barren base + one seeded signature bright patch (a Tombaugh Regio nod).
 * No binary-companion logic here on purpose: a MoonRegime "binary"
 * companion is emitted as an ordinary CelestialObject in the dwarf's
 * `moons` array (see core/moons.ts's drawDwarfMoons), positioned by the
 * renderer's existing generic orbit math — it's just another body that
 * happens to reuse this exact draw function (see moons.ts). No special
 * "attached companion" compositing belongs in this module.
 */
export function buildDwarfGeometry(seed: number): DwarfGeometry {
  const rand = mulberry32(seed);
  const craters = buildSeededBlobs(
    rand,
    5,
    0.05,
    0.6,
    0.05,
    0.1,
    0.08,
    0.13,
    false,
  );
  const regio = {
    angle: rand() * Math.PI * 2,
    dist: 0.15 + rand() * 0.2,
    size: 0.28 + rand() * 0.1,
    threshold: 0.5 + rand() * 0.15,
  };
  return { craters, regio };
}

function terminator(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  strength: number,
  warm: boolean,
): void {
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
  grad.addColorStop(0.19, "rgba(0,0,0,0)");
  grad.addColorStop(1, `rgba(0,0,0,${0.6 * (0.5 + 0.5 * strength)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
}

/** Draws one dwarf planet's barren fill, craters, signature bright patch,
 * and border. `t` is this body's zoom-in progress. */
/**
 * `camScale` is required because every `ctx.lineWidth` value here is set
 * in WORLD units, which the ambient canvas transform multiplies by
 * `camScale` before anything reaches the screen — see terrestrial.ts's
 * `drawTerrestrial` doc comment for the full explanation.
 */
export function drawDwarfPlanet(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  climate: ClimateClass,
  geom: DwarfGeometry,
  t: number,
  camScale: number,
): void {
  const base = hexToRgb(BASE_HEX[climate]);
  const border = hexToRgb(BORDER_HEX[climate]);
  const isHot = climate === ClimateClass.Lava || climate === ClimateClass.Hot;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = rgbToCss(base);
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  ctx.strokeStyle = rgbToCss(tint(base, -35));
  ctx.fillStyle = rgbToCss(tint(base, 15));
  for (const c of geom.craters) {
    const a = revealAlpha(t, c.threshold, 0.1);
    if (a <= 0.01) continue;
    const kx = cx + Math.cos(c.angle) * c.dist * r;
    const ky = cy + Math.sin(c.angle) * c.dist * r;
    ctx.globalAlpha = 0.5 * a;
    ctx.lineWidth = Math.max(0.4 / camScale, r * 0.028);
    ctx.beginPath();
    ctx.arc(kx, ky, c.size * r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.18 * a;
    ctx.beginPath();
    ctx.arc(kx, ky, c.size * r * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const regioA = revealAlpha(t, geom.regio.threshold, 0.18);
  if (regioA > 0.01) {
    const rx = cx + Math.cos(geom.regio.angle) * geom.regio.dist * r;
    const ry = cy + Math.sin(geom.regio.angle) * geom.regio.dist * r;
    ctx.globalAlpha = 0.65 * regioA;
    ctx.fillStyle = isHot ? "#ffcf8a" : "#eef6ff";
    ctx.beginPath();
    ctx.ellipse(
      rx,
      ry,
      geom.regio.size * r,
      geom.regio.size * r * 0.8,
      0.3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  terminator(ctx, cx, cy, r, 0.7 + 0.3 * t, isHot);
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = rgbToCss(border);
  ctx.lineWidth = Math.max(1 / camScale, r * 0.035);
  ctx.stroke();
}
