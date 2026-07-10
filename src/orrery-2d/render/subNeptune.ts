import { ClimateClass } from "../../core/types.ts";
import { mulberry32 } from "./rng.ts";
import { hexToRgb, hueShift, rgbToCss, tint } from "./color.ts";
import { revealAlpha } from "./reveal.ts";

const BASE_HEX: Record<ClimateClass, string> = {
  [ClimateClass.Lava]: "#b8492e",
  [ClimateClass.Hot]: "#d98a52",
  [ClimateClass.Warm]: "#d9b46a",
  [ClimateClass.Temperate]: "#a8c4c0",
  [ClimateClass.Frozen]: "#cfe0e6",
  [ClimateClass.None]: "#a8c4c0",
};
const BORDER_HEX: Record<ClimateClass, string> = {
  [ClimateClass.Lava]: "#7a2c1a",
  [ClimateClass.Hot]: "#9c6234",
  [ClimateClass.Warm]: "#a3813c",
  [ClimateClass.Temperate]: "#6c9490",
  [ClimateClass.Frozen]: "#8fa8ae",
  [ClimateClass.None]: "#6c9490",
};

export interface SubNeptuneGeometry {
  bands: { y: number; phase: number }[];
  tail: { dist: number; jitter: number; threshold: number }[];
  hueDeg: number;
}

/** Sub-Neptune is defined by low bulk density (classifyStructural) — there
 * is never a solid surface, at any climate, so unlike terrestrial worlds
 * this has no surface-character axis: just a calm haze deck at every
 * climate, and (rarely, since envelopeModel.floor = 0.05 — not physically
 * zero) a photoevaporation tail when hot/lava. */
export function buildSubNeptuneGeometry(
  seed: number,
  climate: ClimateClass,
): SubNeptuneGeometry {
  const rand = mulberry32(seed);
  const bands: SubNeptuneGeometry["bands"] = [];
  for (let i = 0; i < 3; i++) {
    bands.push({
      y: (i + 0.5) / 3 + (rand() - 0.5) * 0.05,
      phase: rand() * Math.PI * 2,
    });
  }
  const tail: SubNeptuneGeometry["tail"] = [];
  if (climate === ClimateClass.Lava || climate === ClimateClass.Hot) {
    for (let p = 0; p < 8; p++) {
      tail.push({
        dist: 1.0 + p * 0.16,
        jitter: (rand() - 0.5) * 0.25,
        threshold: 0.3 + p * 0.06 + rand() * 0.05,
      });
    }
  }
  const hueDeg = (rand() - 0.5) * 24;
  return { bands, tail, hueDeg };
}

function terminator(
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

/** Draws one sub-Neptune's always-hazy fill, calm banding, optional
 * photoevaporation tail, and border. `t` is this body's zoom-in progress.
 *
 * `camScale` is required because every `ctx.lineWidth`/small-feature-size
 * value here is set in WORLD units, which the ambient canvas transform
 * multiplies by `camScale` before anything reaches the screen — see
 * terrestrial.ts's `drawTerrestrial` doc comment for the full explanation. */
export function drawSubNeptune(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  climate: ClimateClass,
  geom: SubNeptuneGeometry,
  t: number,
  camScale: number,
): void {
  const base = hueShift(hexToRgb(BASE_HEX[climate]), geom.hueDeg);
  const border = hueShift(hexToRgb(BORDER_HEX[climate]), geom.hueDeg);
  const isHot = climate === ClimateClass.Lava || climate === ClimateClass.Hot;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = rgbToCss(base);
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  ctx.globalAlpha = 0.3;
  ctx.fillStyle = rgbToCss(tint(base, -15));
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.globalAlpha = 1;

  for (let i = 0; i < geom.bands.length; i++) {
    const b = geom.bands[i];
    const by = cy - r + b.y * r * 2;
    ctx.globalAlpha = 0.1 + 0.08 * t;
    ctx.strokeStyle = rgbToCss(tint(base, i % 2 === 0 ? 20 : -20));
    ctx.lineWidth = Math.max(0.6 / camScale, r * 0.18);
    ctx.beginPath();
    const steps = 16;
    for (let s = 0; s <= steps; s++) {
      const sx = cx - r + (r * 2 * s) / steps;
      const wob = Math.sin((s / steps) * Math.PI * 2.4 + b.phase) * r * 0.04 *
        t;
      if (s === 0) ctx.moveTo(sx, by + wob);
      else ctx.lineTo(sx, by + wob);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const hazeGrad = ctx.createRadialGradient(cx, cy, r * 0.65, cx, cy, r * 1.02);
  hazeGrad.addColorStop(0, "rgba(255,255,255,0)");
  hazeGrad.addColorStop(1, `rgba(255,255,255,${0.18 + 0.1 * t})`);
  ctx.fillStyle = hazeGrad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  terminator(ctx, cx, cy, r, 0.7 + 0.3 * t, 0.75, isHot);
  ctx.restore();

  if (geom.tail.length) {
    for (const p of geom.tail) {
      const a = revealAlpha(t, p.threshold, 0.15);
      if (a <= 0.01) continue;
      const tx = cx - r * p.dist;
      const ty = cy + r * p.jitter * p.dist;
      ctx.globalAlpha = 0.5 * a * (1 - (p.dist - 1) / 1.3);
      ctx.fillStyle = rgbToCss(tint(base, 40));
      ctx.beginPath();
      ctx.arc(
        tx,
        ty,
        Math.max(0.6 / camScale, r * 0.05 * (1 - (p.dist - 1) / 1.6)),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = rgbToCss(border);
  ctx.lineWidth = Math.max(1 / camScale, r * 0.035);
  ctx.stroke();
}
