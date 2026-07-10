import { mulberry32 } from "./rng.ts";
import { buildIrregularPolygon, type PolygonVertex } from "./features.ts";
import { clamp01, revealAlpha } from "./reveal.ts";

/**
 * A comet's defining visual trait is orbital position, not camera zoom — a
 * nucleus near aphelion looks nothing like the same nucleus near perihelion.
 * `a`/`c` are the orbit's semi-major axis and focus offset (world units,
 * same as engine.ts's AnimObj.a/.c); `worldX`/`worldY` are the body's
 * current position, with the star at the origin. Returns 0 at aphelion, 1
 * at periapsis. A circular orbit (c === 0) has no perihelion/aphelion
 * distinction, so it returns a constant 0.5.
 */
export function cometCloseness(
  a: number,
  c: number,
  worldX: number,
  worldY: number,
): number {
  if (c <= 0) return 0.5;
  const dist = Math.hypot(worldX, worldY);
  const periapsis = a - c;
  const aphelion = a + c;
  return clamp01(1 - (dist - periapsis) / (aphelion - periapsis));
}

export interface CometGeometry {
  shape: PolygonVertex[];
  dustParticles: { t: number; spread: number }[];
  ionParticles: { t: number; spread: number }[];
}

export function buildCometGeometry(seed: number): CometGeometry {
  const rand = mulberry32(seed);
  const shape = buildIrregularPolygon(rand, 10, 1);
  const dustParticles: CometGeometry["dustParticles"] = [];
  for (let i = 0; i < 14; i++) {
    dustParticles.push({ t: rand(), spread: rand() - 0.5 });
  }
  const ionParticles: CometGeometry["ionParticles"] = [];
  for (let i = 0; i < 10; i++) {
    ionParticles.push({ t: rand(), spread: (rand() - 0.5) * 0.3 });
  }
  return { shape, dustParticles, ionParticles };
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

/**
 * Draws one comet: a permanent faint glow (so the nucleus reads even at
 * rest — a dark-rock fill was tried during prototyping and was invisible
 * against the black starfield background at small sizes; don't reintroduce
 * that), a bright icy nucleus, and — as `closeness` rises toward 1 — a
 * brightening coma plus a broad curved dust tail and a thin straight ion
 * tail, both pointing away from the star.
 */
export function drawComet(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  nucleusR: number,
  geom: CometGeometry,
  closeness: number,
  camScale: number,
): void {
  const ionAngle = -2.5;
  const dustAngle = -2.15;
  const comaR = nucleusR * (1.4 + closeness * 3.2);

  const restGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, nucleusR * 2.2);
  restGlow.addColorStop(0, `rgba(220,235,255,${0.45 * (1 - closeness * 0.6)})`);
  restGlow.addColorStop(1, "rgba(220,235,255,0)");
  ctx.fillStyle = restGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, nucleusR * 2.2, 0, Math.PI * 2);
  ctx.fill();

  if (closeness > 0.03) {
    const comaGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, comaR);
    comaGrad.addColorStop(0, `rgba(210,225,255,${0.5 * closeness})`);
    comaGrad.addColorStop(1, "rgba(210,225,255,0)");
    ctx.fillStyle = comaGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, comaR, 0, Math.PI * 2);
    ctx.fill();
  }

  if (closeness > 0.08) {
    const dustLen = nucleusR * 10 * closeness;
    for (const p of geom.dustParticles) {
      const reveal = clamp01((closeness - 0.05) / 0.5);
      if (p.t > reveal) continue;
      const dist = p.t * dustLen;
      const curve = p.t * p.t * nucleusR * 2.2;
      const dx = cx + Math.cos(dustAngle) * dist +
        Math.sin(dustAngle) * (p.spread * nucleusR * 2 + curve);
      const dy = cy + Math.sin(dustAngle) * dist -
        Math.cos(dustAngle) * (p.spread * nucleusR * 2 + curve);
      ctx.globalAlpha = 0.4 * closeness * (1 - p.t * 0.6);
      ctx.fillStyle = "#e8dfc0";
      ctx.beginPath();
      ctx.arc(
        dx,
        dy,
        Math.max(0.6 / camScale, nucleusR * 0.16 * (1 - p.t * 0.5)),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  if (closeness > 0.2) {
    const ionLen = nucleusR * 13 * closeness;
    ctx.globalAlpha = 0.5 * revealAlpha(closeness, 0.2, 0.5);
    ctx.strokeStyle = "#8fc4ff";
    ctx.lineWidth = Math.max(0.5 / camScale, nucleusR * 0.14);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(
      cx + Math.cos(ionAngle) * ionLen,
      cy + Math.sin(ionAngle) * ionLen,
    );
    ctx.stroke();
    for (const p of geom.ionParticles) {
      const reveal = clamp01((closeness - 0.25) / 0.4);
      if (p.t > reveal) continue;
      const dist = p.t * ionLen;
      const ix = cx + Math.cos(ionAngle) * dist +
        Math.sin(ionAngle) * p.spread * nucleusR * 3;
      const iy = cy + Math.sin(ionAngle) * dist -
        Math.cos(ionAngle) * p.spread * nucleusR * 3;
      ctx.globalAlpha = 0.4 * closeness * (1 - p.t * 0.5);
      ctx.fillStyle = "#bfe0ff";
      ctx.beginPath();
      ctx.arc(
        ix,
        iy,
        Math.max(0.5 / camScale, nucleusR * 0.09),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  ctx.save();
  polygonPath(ctx, cx, cy, geom.shape, nucleusR);
  ctx.clip();
  ctx.fillStyle = "#dce8f5";
  ctx.fillRect(cx - nucleusR, cy - nucleusR, nucleusR * 2, nucleusR * 2);
  const crescent = ctx.createRadialGradient(
    cx + nucleusR * 0.3,
    cy - nucleusR * 0.3,
    0,
    cx,
    cy,
    nucleusR * 1.4,
  );
  crescent.addColorStop(0, "rgba(255,255,255,0.35)");
  crescent.addColorStop(1, "rgba(60,70,85,0.5)");
  ctx.fillStyle = crescent;
  ctx.fillRect(cx - nucleusR, cy - nucleusR, nucleusR * 2, nucleusR * 2);
  ctx.restore();

  polygonPath(ctx, cx, cy, geom.shape, nucleusR);
  ctx.strokeStyle = "#15151a";
  ctx.lineWidth = Math.max(0.6 / camScale, nucleusR * 0.08);
  ctx.stroke();
}
