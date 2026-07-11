// Mover support for the 2D orrery: per-frame world positions anchored to the
// engine's AnimObj records, hit-testing, and station-glyph rendering. Pure
// module — no engine state. Display policy: offsets scale by AU_SCALE for
// star anchors and AU_SCALE·MOON_ORBIT_SCALE for non-star anchors, matching
// how orbitParams scales moon orbits, so a station visibly rings its anchor.
import type { MoverState } from "../travel/movers.ts";
import { orbitPeriodDays } from "../travel/movers.ts";
import { muBody, muStar } from "../travel/units.ts";
import { AU_SCALE, MOON_ORBIT_SCALE } from "../core/kinematics.ts";

const DEFAULT_COLOR = "#ffd633";

/** The anchor fields movers need from an engine AnimObj (+ masses). */
export interface MoverAnchor {
  worldX: number;
  worldY: number;
  isStar: boolean;
  isMoon: boolean;
  /** Star anchors: mass in M☉ (massEarths unused). */
  massSolar: number;
  /** Non-star anchors: mass in M⊕ (massSolar unused). */
  massEarths: number;
}

export interface MoverWorldPos {
  id: string;
  x: number;
  y: number;
}

/** Per-mover style resolved by the engine from MoverView. */
export interface MoverStyle {
  color?: string;
  label?: string;
}

/** World position of an orbit- or lagrange-kind mover around its anchor.
 *  (Lagrange movers are positioned by the engine via lagrangeMarkerPos —
 *  this function only handles the orbit kind; see engine wiring.) */
export function moverMarkerPos(
  anchor: MoverAnchor,
  state: Extract<MoverState, { kind: "orbit" }>,
  elapsedDays: number,
): { x: number; y: number } {
  const mu = anchor.isStar
    ? muStar(anchor.massSolar)
    : muBody(anchor.massEarths);
  const period = orbitPeriodDays(mu, state.orbitRadiusAu);
  const theta = 2 * Math.PI *
    (((state.phase0 + elapsedDays / period) % 1 + 1) % 1);
  const scale = anchor.isStar ? AU_SCALE : AU_SCALE * MOON_ORBIT_SCALE;
  const r = state.orbitRadiusAu * scale;
  return {
    x: anchor.worldX + r * Math.cos(theta),
    y: anchor.worldY + r * Math.sin(theta),
  };
}

/** Nearest mover within minHit world units of (wx, wy), or null. */
export function hitTestMovers(
  movers: MoverWorldPos[],
  wx: number,
  wy: number,
  minHit: number,
): MoverWorldPos | null {
  let best: MoverWorldPos | null = null;
  let bestDist = Infinity;
  for (const m of movers) {
    const d = Math.hypot(m.x - wx, m.y - wy);
    if (d < minHit && d < bestDist) {
      best = m;
      bestDist = d;
    }
  }
  return best;
}

function drawStationGlyph(
  ctx: CanvasRenderingContext2D,
  scale: number,
  x: number,
  y: number,
  color: string,
) {
  const gs = 7 / scale;
  const lw = 1.5 / scale;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, gs * 0.35, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-gs, 0);
  ctx.lineTo(gs, 0);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw * 0.8;
  ctx.stroke();
  ctx.fillStyle = color;
  const pw = gs * 0.5;
  const ph = gs * 0.9;
  ctx.fillRect(-gs - pw, -ph / 2, pw, ph);
  ctx.fillRect(gs, -ph / 2, pw, ph);
  ctx.restore();
}

/** Station glyph per mover, plus a small labeled badge above it when a
 *  label is set. Colors default to the route-overlay yellow. */
export function drawMovers(
  ctx: CanvasRenderingContext2D,
  scale: number,
  movers: MoverWorldPos[],
  styles: Record<string, MoverStyle>,
): void {
  for (const m of movers) {
    const style = styles[m.id] ?? {};
    const color = style.color ?? DEFAULT_COLOR;
    drawStationGlyph(ctx, scale, m.x, m.y, color);
    if (style.label) {
      const r = 4 / scale;
      const offsetY = 9 / scale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(m.x, m.y - offsetY, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = "#000";
      ctx.font = `bold ${r * 1.4}px serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(style.label, m.x, m.y - offsetY);
      ctx.restore();
    }
  }
}
