// L-point marker support for the 2D orrery: per-frame world positions on the
// parent's scaled same-shape ellipse, marker hit-testing, and the crosshair
// rendering. Pure module — no engine state — so it is unit-testable; engine.ts
// wires it to its AnimObj records (whose field names LagrangeMarkerParent
// deliberately matches).
import type { LagrangePoint } from "../travel/index.ts";
import { lagrangePointGeometry } from "../travel/index.ts";
import { eccentricAngleAtTime, orbitPosition } from "../core/kinematics.ts";

const MARKER_COLOR = "#7eb8f7";

export interface LagrangeMarkerParent {
  /** Parent's orbit ellipse in world units (already AU_SCALE-scaled). */
  a: number;
  b: number;
  c: number;
  periapsisAngle: number;
  /** Mean anomaly at t=0, radians. */
  initialAngle: number;
  /** Days. */
  orbitPeriod: number;
  retrograde: boolean;
}

export interface LagrangeMarkerPos {
  bodyId: string;
  point: LagrangePoint;
  x: number;
  y: number;
}

/**
 * World position of a parent's L-point at `elapsedDays`: the parent's ellipse
 * scaled by the collinear radius factor, phase-shifted by the (retrograde-
 * flipped) equilateral offset, propagated at the PARENT's period so the point
 * co-rotates with the parent (L1 stays co-linear). Matches lagrangePointStates
 * up to the AU_SCALE world-unit factor.
 */
export function lagrangeMarkerPos(
  parent: LagrangeMarkerParent,
  point: LagrangePoint,
  mu: number,
  elapsedDays: number,
): { x: number; y: number } {
  const { radiusFactor, phaseOffset } = lagrangePointGeometry(point, mu);
  const signed = parent.retrograde ? -phaseOffset : phaseOffset;
  const e = parent.a > 0 ? parent.c / parent.a : 0;
  const E = eccentricAngleAtTime(
    parent.initialAngle + signed * 2 * Math.PI,
    parent.orbitPeriod,
    elapsedDays,
    e,
    parent.retrograde,
  );
  return orbitPosition(
    parent.a * radiusFactor,
    parent.b * radiusFactor,
    parent.c * radiusFactor,
    E,
    parent.periapsisAngle,
  );
}

/** Nearest marker within `minHit` world units of (wx, wy), or null. */
export function hitTestLagrangeMarkers(
  markers: LagrangeMarkerPos[],
  wx: number,
  wy: number,
  minHit: number,
): { bodyId: string; point: LagrangePoint } | null {
  let best: { bodyId: string; point: LagrangePoint } | null = null;
  let bestDist = Infinity;
  for (const m of markers) {
    const d = Math.hypot(m.x - wx, m.y - wy);
    if (d < minHit && d < bestDist) {
      best = { bodyId: m.bodyId, point: m.point };
      bestDist = d;
    }
  }
  return best;
}

/** Crosshair + monospace label per marker; the selected one is larger/brighter. */
export function drawLagrangeMarkers(
  ctx: CanvasRenderingContext2D,
  scale: number,
  markers: LagrangeMarkerPos[],
  selected?: { bodyId: string; point: LagrangePoint },
): void {
  for (const m of markers) {
    const isSelected = selected?.bodyId === m.bodyId &&
      selected?.point === m.point;
    const size = (isSelected ? 6 : 4) / scale;
    const alpha = isSelected ? 0.9 : 0.3;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(m.x, m.y);
    ctx.beginPath();
    ctx.moveTo(-size, 0);
    ctx.lineTo(size, 0);
    ctx.moveTo(0, -size);
    ctx.lineTo(0, size);
    ctx.strokeStyle = MARKER_COLOR;
    ctx.lineWidth = 1.2 / scale;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `${(isSelected ? 10 : 8) / scale}px monospace`;
    ctx.fillStyle = MARKER_COLOR;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(m.point, m.x + size + 2 / scale, m.y - size / 2);
    ctx.restore();
  }
}
