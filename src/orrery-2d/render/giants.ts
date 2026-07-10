import { ClimateClass, type RingSpec } from "../../core/types.ts";
import { mulberry32 } from "./rng.ts";
import { hexToRgb, hueShift, type RgbColor, rgbToCss, tint } from "./color.ts";
import { revealAlpha } from "./reveal.ts";

export type GiantType = "gasGiant" | "iceGiant";

const BASE_HEX: Record<GiantType, Record<ClimateClass, string>> = {
  gasGiant: {
    [ClimateClass.Lava]: "#4a2a1a",
    [ClimateClass.Hot]: "#d9a24e",
    [ClimateClass.Warm]: "#c98a52",
    [ClimateClass.Temperate]: "#c2a06a",
    [ClimateClass.Frozen]: "#a8927a",
    [ClimateClass.None]: "#c2a06a",
  },
  iceGiant: {
    [ClimateClass.Lava]: "#2a5a5a",
    [ClimateClass.Hot]: "#4fa0a0",
    [ClimateClass.Warm]: "#4090b0",
    [ClimateClass.Temperate]: "#2a5f9c",
    [ClimateClass.Frozen]: "#9fd0e0",
    [ClimateClass.None]: "#2a5f9c",
  },
};
const BORDER_HEX: Record<GiantType, Record<ClimateClass, string>> = {
  gasGiant: {
    [ClimateClass.Lava]: "#2a160c",
    [ClimateClass.Hot]: "#9c701e",
    [ClimateClass.Warm]: "#8c5c2e",
    [ClimateClass.Temperate]: "#7c6238",
    [ClimateClass.Frozen]: "#6c5c4a",
    [ClimateClass.None]: "#7c6238",
  },
  iceGiant: {
    [ClimateClass.Lava]: "#123030",
    [ClimateClass.Hot]: "#296868",
    [ClimateClass.Warm]: "#1e5c74",
    [ClimateClass.Temperate]: "#173d66",
    [ClimateClass.Frozen]: "#5a9cb0",
    [ClimateClass.None]: "#173d66",
  },
};
const BAND_HEX: Record<GiantType, Record<ClimateClass, string>> = {
  gasGiant: {
    [ClimateClass.Lava]: "#ff9a4a",
    [ClimateClass.Hot]: "#8a5a24",
    [ClimateClass.Warm]: "#7a4c1e",
    [ClimateClass.Temperate]: "#6a4c28",
    [ClimateClass.Frozen]: "#4a4038",
    [ClimateClass.None]: "#6a4c28",
  },
  iceGiant: {
    [ClimateClass.Lava]: "#7affe0",
    [ClimateClass.Hot]: "#e0f8ff",
    [ClimateClass.Warm]: "#dff0f8",
    [ClimateClass.Temperate]: "#dff0f8",
    [ClimateClass.Frozen]: "#eaf8ff",
    [ClimateClass.None]: "#dff0f8",
  },
};

export interface GiantGeometry {
  bands: { y: number; phase: number; amp: number }[];
  storm: { angle: number; dist: number; threshold: number };
  glowStreaks: { y: number; width: number; threshold: number }[];
  hueDeg: number;
}

export function buildGiantGeometry(
  seed: number,
  climate: ClimateClass,
): GiantGeometry {
  const rand = mulberry32(seed);
  const bandCount = 5 + Math.floor(rand() * 3);
  const bands: GiantGeometry["bands"] = [];
  for (let i = 0; i < bandCount; i++) {
    bands.push({
      y: (i + 0.5) / bandCount + (rand() - 0.5) * 0.03,
      phase: rand() * Math.PI * 2,
      amp: 0.3 + rand() * 0.5,
    });
  }
  const storm = {
    angle: rand() * Math.PI * 2,
    dist: 0.25 + rand() * 0.3,
    threshold: 0.5 + rand() * 0.2,
  };
  const glowStreaks: GiantGeometry["glowStreaks"] = [];
  if (climate === ClimateClass.Lava || climate === ClimateClass.Hot) {
    for (let s = 0; s < 4; s++) {
      glowStreaks.push({
        y: rand(),
        width: 0.3 + rand() * 0.4,
        threshold: 0.1 + s * 0.18 + rand() * 0.08,
      });
    }
  }
  const hueDeg = (rand() - 0.5) * 24;
  return { bands, storm, glowStreaks, hueDeg };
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

function drawRings(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  ringColor: RgbColor,
  rings: RingSpec,
  camScale: number,
): void {
  const bright = rings.prominence === "bright";
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.35);
  ctx.strokeStyle = rgbToCss(ringColor);
  ctx.globalAlpha = bright ? 0.75 : 0.35;
  ctx.lineWidth = Math.max(1 / camScale, r * (bright ? 0.1 : 0.06));
  const innerR = rings.innerRadiusPlanetRadii * r;
  const outerR = rings.outerRadiusPlanetRadii * r;
  const squash = 0.28;
  ctx.beginPath();
  ctx.ellipse(0, 0, outerR, outerR * squash, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, innerR, innerR * squash, 0, 0, Math.PI * 2);
  ctx.stroke();
  if (bright) {
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = Math.max(0.6 / camScale, r * 0.04);
    const midR = (innerR + outerR) / 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, midR, midR * squash, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws one gas/ice giant's rings (if any), fill, bands, storm, thermal
 * glow, limb haze, and border. `t` is this body's zoom-in progress.
 *
 * `camScale` is required because every `ctx.lineWidth`/small-feature-size
 * value here is set in WORLD units, which the ambient canvas transform
 * multiplies by `camScale` before anything reaches the screen — see
 * terrestrial.ts's `drawTerrestrial` doc comment for the full explanation. */
export function drawGiant(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  type: GiantType,
  climate: ClimateClass,
  geom: GiantGeometry,
  t: number,
  rings: RingSpec | undefined,
  camScale: number,
): void {
  const base = hueShift(hexToRgb(BASE_HEX[type][climate]), geom.hueDeg);
  const border = hueShift(hexToRgb(BORDER_HEX[type][climate]), geom.hueDeg);
  const bandColor = hueShift(hexToRgb(BAND_HEX[type][climate]), geom.hueDeg);
  const isHot = climate === ClimateClass.Lava || climate === ClimateClass.Hot;
  const isCold = climate === ClimateClass.Frozen;

  if (rings) {
    drawRings(
      ctx,
      cx,
      cy,
      r,
      tint(bandColor, isCold ? 0 : -10),
      rings,
      camScale,
    );
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = rgbToCss(base);
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  const bandN = Math.max(2, Math.round(geom.bands.length * (0.35 + 0.65 * t)));
  for (let i = 0; i < bandN; i++) {
    const b = geom.bands[i];
    const by = cy - r + b.y * r * 2;
    const contrast = isHot ? 0.28 : (isCold ? 0.12 : 0.2);
    ctx.globalAlpha = contrast * 0.5 + contrast * 0.5 * t;
    ctx.strokeStyle = rgbToCss(
      tint(base, i % 2 === 0 ? (isHot ? 35 : 25) : (isHot ? -35 : -25)),
    );
    ctx.lineWidth = Math.max(0.6 / camScale, r * (2 / geom.bands.length) * 0.9);
    ctx.beginPath();
    const steps = 20;
    for (let s = 0; s <= steps; s++) {
      const sx = cx - r + (r * 2 * s) / steps;
      const wob = Math.sin((s / steps) * Math.PI * 3 + b.phase) * b.amp * r *
        0.05 * t;
      if (s === 0) ctx.moveTo(sx, by + wob);
      else ctx.lineTo(sx, by + wob);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  for (const gs of geom.glowStreaks) {
    const a = revealAlpha(t, gs.threshold, 0.15);
    if (a <= 0.01) continue;
    const gy = cy - r + gs.y * r * 2;
    ctx.globalAlpha = 0.4 * a;
    ctx.fillStyle = rgbToCss(bandColor);
    ctx.fillRect(cx - r * gs.width, gy - r * 0.03, r * gs.width * 2, r * 0.06);
  }
  ctx.globalAlpha = 1;

  const stormA = revealAlpha(t, geom.storm.threshold, 0.2);
  if (stormA > 0.01) {
    const sx = cx + Math.cos(geom.storm.angle) * geom.storm.dist * r;
    const sy = cy + Math.sin(geom.storm.angle) * geom.storm.dist * r * 0.6;
    ctx.globalAlpha = 0.5 * stormA;
    ctx.fillStyle = isHot ? "#ffd0a0" : rgbToCss(tint(base, 40));
    ctx.beginPath();
    ctx.ellipse(sx, sy, r * 0.22, r * 0.13, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  if (type === "iceGiant") {
    const hazeA = 0.15 + (isCold ? 0.15 : 0) + 0.15 * t;
    const grad = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, r * 1.02);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(1, `rgba(255,255,255,${hazeA})`);
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  terminator(
    ctx,
    cx,
    cy,
    r,
    0.7 + 0.3 * t,
    type === "iceGiant" ? 0.7 : 0.5,
    isHot,
  );
  ctx.restore();

  const rimA = revealAlpha(t, 0.3, 0.3);
  if (rimA > 0.01) {
    ctx.save();
    ctx.globalAlpha = 0.35 * rimA;
    ctx.strokeStyle = isHot ? "#ffb060" : "#ffffff";
    ctx.lineWidth = Math.max(0.5 / camScale, r * 0.022);
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0, r - ctx.lineWidth), -2.5, -0.6);
    ctx.stroke();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = rgbToCss(border);
  ctx.lineWidth = Math.max(1 / camScale, r * 0.035);
  ctx.stroke();
}
