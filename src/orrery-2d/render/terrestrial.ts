import { ClimateClass } from "../../core/types.ts";
import { mulberry32 } from "./rng.ts";
import { hexToRgb, rgbToCss, tint } from "./color.ts";
import { revealAlpha } from "./reveal.ts";
import {
  buildSeededBlobs,
  buildSeededCracks,
  type SeededBlob,
  type SeededCrack,
} from "./features.ts";

/**
 * Render-only second axis, crossed with the real `climateClass` — not a new
 * physics field, a seeded visual roll. See the design spec's "Terrestrial
 * worlds" section. Shared by rockyPlanet, superEarth, and moon regimes
 * regular/impact — there is no per-type variant of this table.
 */
export type Surface = "desert" | "ocean" | "cloudShrouded" | "barren";
export const SURFACES: Surface[] = [
  "desert",
  "ocean",
  "cloudShrouded",
  "barren",
];

const SURFACE_WEIGHTS: Record<ClimateClass, Record<Surface, number>> = {
  [ClimateClass.Lava]: { desert: 40, ocean: 5, cloudShrouded: 35, barren: 20 },
  [ClimateClass.Hot]: { desert: 35, ocean: 15, cloudShrouded: 30, barren: 20 },
  [ClimateClass.Warm]: { desert: 25, ocean: 30, cloudShrouded: 20, barren: 25 },
  [ClimateClass.Temperate]: {
    desert: 25,
    ocean: 30,
    cloudShrouded: 15,
    barren: 30,
  },
  [ClimateClass.Frozen]: {
    desert: 20,
    ocean: 20,
    cloudShrouded: 10,
    barren: 50,
  },
  [ClimateClass.None]: { desert: 25, ocean: 25, cloudShrouded: 25, barren: 25 },
};

const MARIA_PROBABILITY = 0.35;

export function pickSurface(
  rand: () => number,
  climate: ClimateClass,
): Surface {
  const weights = SURFACE_WEIGHTS[climate];
  const total = SURFACES.reduce((sum, s) => sum + weights[s], 0);
  let roll = rand() * total;
  for (const surface of SURFACES) {
    roll -= weights[surface];
    if (roll <= 0) return surface;
  }
  return SURFACES[SURFACES.length - 1];
}

const BASE_HEX: Record<Surface, Record<ClimateClass, string>> = {
  desert: {
    [ClimateClass.Lava]: "#7a3a28",
    [ClimateClass.Hot]: "#b08040",
    [ClimateClass.Warm]: "#a86a3c",
    [ClimateClass.Temperate]: "#9c5a3e",
    [ClimateClass.Frozen]: "#8a6a58",
    [ClimateClass.None]: "#9c5a3e",
  },
  ocean: {
    [ClimateClass.Lava]: "#3a5a5a",
    [ClimateClass.Hot]: "#1f6f7a",
    [ClimateClass.Warm]: "#1f6f8a",
    [ClimateClass.Temperate]: "#1f5f8a",
    [ClimateClass.Frozen]: "#33606c",
    [ClimateClass.None]: "#1f5f8a",
  },
  cloudShrouded: {
    [ClimateClass.Lava]: "#caa86a",
    [ClimateClass.Hot]: "#d9c9a0",
    [ClimateClass.Warm]: "#c9c4b0",
    [ClimateClass.Temperate]: "#c7cdd4",
    [ClimateClass.Frozen]: "#d8e2e8",
    [ClimateClass.None]: "#c7cdd4",
  },
  barren: {
    [ClimateClass.Lava]: "#5a4038",
    [ClimateClass.Hot]: "#8a7860",
    [ClimateClass.Warm]: "#7a7668",
    [ClimateClass.Temperate]: "#8a8a8a",
    [ClimateClass.Frozen]: "#aab0b8",
    [ClimateClass.None]: "#8a8a8a",
  },
};

const BORDER_HEX: Record<Surface, Record<ClimateClass, string>> = {
  desert: {
    [ClimateClass.Lava]: "#3f180f",
    [ClimateClass.Hot]: "#6b4a1e",
    [ClimateClass.Warm]: "#5c3a1c",
    [ClimateClass.Temperate]: "#5a2f1e",
    [ClimateClass.Frozen]: "#4c3a30",
    [ClimateClass.None]: "#5a2f1e",
  },
  ocean: {
    [ClimateClass.Lava]: "#1c3232",
    [ClimateClass.Hot]: "#0f3d42",
    [ClimateClass.Warm]: "#0f3d4c",
    [ClimateClass.Temperate]: "#0f324c",
    [ClimateClass.Frozen]: "#1a3438",
    [ClimateClass.None]: "#0f324c",
  },
  cloudShrouded: {
    [ClimateClass.Lava]: "#8c7440",
    [ClimateClass.Hot]: "#a8966a",
    [ClimateClass.Warm]: "#96906f",
    [ClimateClass.Temperate]: "#8f96a0",
    [ClimateClass.Frozen]: "#9aa8b0",
    [ClimateClass.None]: "#8f96a0",
  },
  barren: {
    [ClimateClass.Lava]: "#2c1e18",
    [ClimateClass.Hot]: "#544636",
    [ClimateClass.Warm]: "#48453a",
    [ClimateClass.Temperate]: "#4c4c4c",
    [ClimateClass.Frozen]: "#6a7278",
    [ClimateClass.None]: "#4c4c4c",
  },
};

export interface TerrestrialGeometry {
  surface: Surface;
  hasMaria: boolean;
  canyons: SeededCrack[];
  dust: SeededBlob[];
  hasPolarCaps: boolean;
  continents: SeededBlob[];
  clouds: SeededBlob[];
  fissures: SeededCrack[];
  bands: { y: number; phase: number; amp: number }[];
  maria: SeededBlob[];
  craters: SeededBlob[];
}

export function buildTerrestrialGeometry(
  seed: number,
  climate: ClimateClass,
): TerrestrialGeometry {
  const rand = mulberry32(seed);
  const surface = pickSurface(rand, climate);
  const geom: TerrestrialGeometry = {
    surface,
    hasMaria: false,
    canyons: [],
    dust: [],
    hasPolarCaps: false,
    continents: [],
    clouds: [],
    fissures: [],
    bands: [],
    maria: [],
    craters: [],
  };

  if (surface === "desert") {
    geom.canyons = buildSeededCracks(rand, 4, 0.1, 0.5, 1.6, 0, 0.15);
    if (
      climate === ClimateClass.Hot || climate === ClimateClass.Lava ||
      climate === ClimateClass.Warm
    ) {
      geom.dust = buildSeededBlobs(
        rand,
        4,
        0.15,
        0.7,
        0.02,
        0.035,
        0.15,
        0.15,
        false,
      );
    }
    if (climate === ClimateClass.Frozen) geom.hasPolarCaps = true;
  } else if (surface === "ocean") {
    geom.continents = buildSeededBlobs(
      rand,
      5,
      0.08,
      0.62,
      0.08,
      0.16,
      0,
      0.16,
      true,
    );
    geom.clouds = buildSeededBlobs(
      rand,
      4,
      0.15,
      0.6,
      0.16,
      0.26,
      0.2,
      0.16,
      false,
    );
    if (climate === ClimateClass.Frozen) {
      geom.fissures = buildSeededCracks(rand, 5, 0.1, 0.55, 2.0, 0, 0.14);
    }
  } else if (surface === "cloudShrouded") {
    for (let i = 0; i < 5; i++) {
      geom.bands.push({
        y: rand(),
        phase: rand() * Math.PI * 2,
        amp: 0.3 + rand() * 0.5,
      });
    }
  } else {
    geom.craters = buildSeededBlobs(
      rand,
      8,
      0.05,
      0.7,
      0.04,
      0.1,
      0.06,
      0.11,
      false,
    );
    geom.hasMaria = rand() < MARIA_PROBABILITY;
    if (geom.hasMaria) {
      geom.maria = buildSeededBlobs(
        rand,
        3,
        0.08,
        0.5,
        0.14,
        0.24,
        0.15,
        0.2,
        false,
      );
    }
  }
  return geom;
}

function terminator(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  strength: number,
  softness: number,
): void {
  const innerStop = 0.15 + softness * 0.55;
  const grad = ctx.createRadialGradient(
    cx - r * 0.4,
    cy - r * 0.4,
    r * 0.05,
    cx,
    cy,
    r * 1.3,
  );
  grad.addColorStop(0, `rgba(255,255,255,${0.14 * strength})`);
  grad.addColorStop(innerStop, "rgba(0,0,0,0)");
  grad.addColorStop(1, `rgba(0,0,0,${0.6 * (0.5 + 0.5 * strength)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
}

function drawCrackPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  crack: SeededCrack,
  alpha: number,
): void {
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  const segs = 5;
  for (let s = 0; s <= segs; s++) {
    const ft = s / segs;
    const angle = crack.a0 + (crack.a1 - crack.a0) * ft;
    const dist = (crack.d0 + (crack.d1 - crack.d0) * ft) * r;
    const x = cx + Math.cos(angle) * dist;
    const y = cy + Math.sin(angle) * dist;
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/** Draws one terrestrial world's fill, surface features, and border. `t` is
 * this body's zoom-in progress (see reveal.ts's `zoomT`). Does not draw the
 * highlight ring or orbit — the caller (bodyDispatch.ts / engine.ts) owns
 * camera/selection-state overlays.
 *
 * `camScale` is required because every `ctx.lineWidth`/small-feature-size
 * value here is set in WORLD units, which the ambient canvas transform
 * (`ctx.setTransform(camScale, ...)` in engine.ts) then multiplies by
 * `camScale` before anything reaches the screen. A "minimum visible
 * thickness" constant (e.g. `0.5`) only means "0.5 screen pixels" if it's
 * divided by `camScale` first — passing it through unconverted turns a
 * hairline stroke into a multi-hundred-pixel blob at deep zoom (camScale
 * can reach 500 — see engine.ts's onWheel/onTouchMove/focus()). */
export function drawTerrestrial(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  climate: ClimateClass,
  geom: TerrestrialGeometry,
  t: number,
  camScale: number,
): void {
  const base = hexToRgb(BASE_HEX[geom.surface][climate]);
  const border = hexToRgb(BORDER_HEX[geom.surface][climate]);
  const isHot = climate === ClimateClass.Lava || climate === ClimateClass.Hot;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = rgbToCss(base);
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  if (geom.surface === "desert") {
    ctx.strokeStyle = rgbToCss(tint(base, -35));
    for (const crack of geom.canyons) {
      const a = revealAlpha(t, crack.threshold, 0.14);
      if (a <= 0.01) continue;
      ctx.lineWidth = Math.max(0.5 / camScale, r * 0.02);
      drawCrackPath(ctx, cx, cy, r, crack, 0.5 * a);
    }
    ctx.globalAlpha = 1;
    if (geom.dust.length) {
      ctx.fillStyle = rgbToCss(tint(base, -30));
      for (const d of geom.dust) {
        const a = revealAlpha(t, d.threshold, 0.12);
        if (a <= 0.01) continue;
        const dx = cx + Math.cos(d.angle) * d.dist * r;
        const dy = cy + Math.sin(d.angle) * d.dist * r;
        ctx.globalAlpha = 0.5 * a;
        ctx.beginPath();
        ctx.arc(dx, dy, d.size * r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (geom.hasPolarCaps) {
      ctx.fillStyle = "#eaf6ff";
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.ellipse(cx, cy - r * 0.78, r * 0.32, r * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.8, r * 0.26, r * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  } else if (geom.surface === "ocean") {
    for (const co of geom.continents) {
      const a = revealAlpha(t, co.threshold, 0.15);
      if (a <= 0.01) continue;
      const cox = cx + Math.cos(co.angle) * co.dist * r;
      const coy = cy + Math.sin(co.angle) * co.dist * r;
      ctx.globalAlpha = 0.85 * a;
      ctx.fillStyle = climate === ClimateClass.Frozen
        ? rgbToCss(tint(base, 40))
        : "#4f7a3a";
      ctx.beginPath();
      ctx.ellipse(
        cox,
        coy,
        co.size * r,
        co.size * r * 0.75,
        co.angle,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const cl of geom.clouds) {
      const a = revealAlpha(t, cl.threshold, 0.2);
      if (a <= 0.01) continue;
      const clx = cx + Math.cos(cl.angle) * cl.dist * r;
      const cly = cy + Math.sin(cl.angle) * cl.dist * r;
      ctx.globalAlpha = 0.28 * a;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(
        clx,
        cly,
        cl.size * r,
        cl.size * r * 0.32,
        0.3,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (geom.fissures.length) {
      ctx.strokeStyle = rgbToCss(tint(base, -30));
      ctx.lineWidth = Math.max(0.5 / camScale, r * 0.02);
      for (const f of geom.fissures) {
        const a = revealAlpha(t, f.threshold, 0.13);
        if (a <= 0.01) continue;
        drawCrackPath(ctx, cx, cy, r, f, 0.55 * a);
      }
      ctx.globalAlpha = 1;
    }
  } else if (geom.surface === "cloudShrouded") {
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = rgbToCss(tint(base, -18));
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
    for (let i = 0; i < geom.bands.length; i++) {
      const b = geom.bands[i];
      const alpha = 0.12 + 0.22 * t;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = rgbToCss(tint(base, i % 2 === 0 ? 30 : -30));
      ctx.lineWidth = Math.max(0.6 / camScale, r * (0.05 + 0.04 * t));
      ctx.beginPath();
      const by = cy - r + b.y * r * 2;
      const steps = 24;
      for (let s = 0; s <= steps; s++) {
        const sx = cx - r + (r * 2 * s) / steps;
        const wob = Math.sin((s / steps) * Math.PI * 4 + b.phase) * b.amp * r *
          0.08 * (0.4 + t);
        if (s === 0) ctx.moveTo(sx, by + wob);
        else ctx.lineTo(sx, by + wob);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.strokeStyle = rgbToCss(tint(base, -40));
    ctx.fillStyle = rgbToCss(tint(base, 15));
    for (const cr of geom.craters) {
      const a = revealAlpha(t, cr.threshold, 0.1);
      if (a <= 0.01) continue;
      const crx = cx + Math.cos(cr.angle) * cr.dist * r;
      const cry = cy + Math.sin(cr.angle) * cr.dist * r;
      ctx.globalAlpha = 0.5 * a;
      ctx.lineWidth = Math.max(0.5 / camScale, r * 0.025);
      ctx.beginPath();
      ctx.arc(crx, cry, cr.size * r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.18 * a;
      ctx.beginPath();
      ctx.arc(crx, cry, cr.size * r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (geom.hasMaria) {
      for (const m of geom.maria) {
        const a = revealAlpha(t, m.threshold, 0.16);
        if (a <= 0.01) continue;
        const mx = cx + Math.cos(m.angle) * m.dist * r;
        const my = cy + Math.sin(m.angle) * m.dist * r;
        ctx.globalAlpha = 0.4 * a;
        ctx.fillStyle = "#3a3f48";
        ctx.beginPath();
        ctx.ellipse(
          mx,
          my,
          m.size * r,
          m.size * r * 0.78,
          m.angle,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  const softness = geom.surface === "cloudShrouded"
    ? 1
    : (geom.surface === "barren" ? 0.08 : 0.4);
  terminator(ctx, cx, cy, r, 0.7 + 0.3 * t, softness);
  ctx.restore();

  if (geom.surface !== "cloudShrouded") {
    const rimA = revealAlpha(t, 0.3, 0.3);
    if (rimA > 0.01) {
      ctx.save();
      ctx.globalAlpha = (geom.surface === "barren" ? 0.55 : 0.35) * rimA;
      ctx.strokeStyle = isHot ? "#ffb060" : "#ffffff";
      ctx.lineWidth = Math.max(0.5 / camScale, r * 0.022);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0, r - ctx.lineWidth), -2.5, -0.6);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = rgbToCss(border);
  ctx.lineWidth = Math.max(1 / camScale, r * 0.035);
  ctx.stroke();
}
