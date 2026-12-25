import type { SolarSystem } from "../core/types.ts";
import {
  AU_SCALE,
  orbitParams,
  SOLAR_TO_EARTH_RADII,
  visualRadius,
} from "../core/kinematics.ts";
import { createEphemeris, type Ephemeris } from "../travel/ephemeris.ts";
import { centroidOf, enclosingRadius } from "../view/framing.ts";
import {
  chevronsAlong,
  hitTestRoutes,
  isPureRole,
} from "../view/route-view-model.ts";
import type { RoutePickTarget, RouteView } from "../view/route-view-model.ts";
import { clearBodyDispatchCaches, drawBody } from "./render/bodyDispatch.ts";

const FLY_DURATION = 1.5;

// Flat colors for route-ghost markers only (drawRoute()'s faint body-tinted
// discs at a route's node times). Real body fill/border now comes from
// drawBody() (see bodyDispatch.ts) — ghosts stay flat/simplified on purpose,
// so this table is intentionally NOT deleted alongside the old TYPE_BORDERS.
const GHOST_COLORS: Record<string, string> = {
  star: "#fff5b0",
  rockyPlanet: "#c1693a",
  gasGiant: "#d4874e",
  iceGiant: "#6ab0d4",
  dwarfPlanet: "#7090b0",
  asteroid: "#555555",
  moon: "#aaaaaa",
  comet: "#88aacc",
  superEarth: "#b07a52",
  subNeptune: "#7fb7c4",
};
const STAR_BORDER = "#ccc380";
const SPECTRAL_STAR_COLOR: Record<string, string> = {
  O: "#9bb0ff",
  B: "#aabfff",
  A: "#cad7ff",
  F: "#f8f7ff",
  G: "#fff5b0",
  K: "#ffcc6f",
  M: "#ff6633",
};

/** Orbit-line styling. Colors are CSS strings, so use `rgba(...)` or
 *  `#RRGGBBAA` for transparency; `width` is in screen pixels. */
export interface OrbitStyle {
  /** Planet/heliocentric orbit lines. Default `#1a3a6a`. */
  planet?: string;
  /** Moon orbit lines. Default `#0a2a2a`. */
  moon?: string;
  /** Line width in screen px. Default 1; 0 draws nothing. */
  width?: number;
  /** Set false to hide orbit lines entirely. Default true. */
  visible?: boolean;
}

export interface CanvasOrreryOptions {
  /** Initial orbit-line styling; change later with `setOrbitStyle()`. */
  orbitStyle?: OrbitStyle;
  /** Fired on a click or single-finger tap (not a drag). The engine acts on
   *  nothing itself: switch on `e.hit`, or use `e.au` for empty space and for
   *  hit-testing what you drew in a draw hook. */
  onTap?: (e: PointerInfo) => void;
  /** Fired on every mouse move over the canvas while not dragging, and with
   *  `null` when the pointer leaves. Mouse only: touch has no hover. */
  onPointerMove?: (e: PointerInfo | null) => void;
  /** Fired when a camera lock ends without the caller asking: the user
   *  pans/zooms, or a `setSystem()` swap removes every locked body. */
  onLockBreak?: () => void;
  /** Draw under the bodies: called each frame after the orbit lines and before
   *  the bodies. The context is in heliocentric AU with the star at the origin,
   *  so `(1, 0)` is 1 AU from the star along +x. Styling set here is discarded
   *  when the hook returns. */
  drawUnderlay?: (ctx: CanvasRenderingContext2D, frame: FrameInfo) => void;
  /** Draw on top of everything: called last each frame. Same context as
   *  `drawUnderlay`: heliocentric AU, star at the origin, styling discarded on
   *  return. */
  drawOverlay?: (ctx: CanvasRenderingContext2D, frame: FrameInfo) => void;
}

/** Where the pointer is and what the engine has under it. */
export interface PointerInfo {
  /** Heliocentric AU, star at the origin: the space the draw hooks use. */
  au: { x: number; y: number };
  /** Px from the canvas's top-left. For a `position: fixed` element add the
   *  canvas's `getBoundingClientRect()` left/top. */
  canvas: { x: number; y: number };
  /** What the engine itself has under the pointer, or null for empty space.
   *  A route wins over a body; otherwise it is the nearest body within
   *  `max(20px, its drawn radius)`. Route targets carry the coordinates of the
   *  `RouteView` they came from. */
  hit:
    | { kind: "route"; target: RoutePickTarget }
    | { kind: "body"; id: string }
    | null;
}

/** What a draw hook is told about the frame being drawn. */
export interface FrameInfo {
  /** The engine's clock for this frame, in days. Bodies are drawn at this day. */
  day: number;
  /** Canvas px per AU at the current zoom. Hooks draw in AU, so a line that
   *  should stay 1.5 px wide is `1.5 / frame.pxPerAu`. */
  pxPerAu: number;
  /** Canvas width in px. */
  width: number;
  /** Canvas height in px. */
  height: number;
}

interface AnimObj {
  id: string;
  type: string;
  data: Record<string, unknown>;
  a: number;
  b: number;
  c: number;
  periapsisAngle: number;
  parentId: string | null;
  worldX: number;
  worldY: number;
  visualR: number;
}

export interface CanvasOrreryHandle {
  /** Load a system, or swap the body set of the one already loaded. A swap
   *  keeps camera, clock, pause, time scale, orbit style, routes, highlight
   *  and locks; highlight and lock ids that are gone are dropped. For a fresh
   *  start call `resetView()`, `setTime(0)`, `resume()`,
   *  `setTimeScale(1)`, `setHighlight([])` and `setRoutes([])`.
   *
   *  The first load fits the whole system and starts the frame loop. Like a
   *  swap it leaves the clock alone: a day, pause, time scale or routes set
   *  before it are kept, so `setTime(180); pause(); setSystem(system)` shows
   *  day 180, paused. With none of those calls it starts on day 0, running.
   *
   *  `null` clears everything, the clock included: day 0, running, time scale
   *  1. The next load counts as a first load again. */
  setSystem(system: SolarSystem | null): void;
  setTimeScale(scale: number): void;
  pause(): void;
  resume(): void;
  /** Move the camera to the given body ids. `lock` tracks their centroid every
   *  frame; `frame` fits them once then leaves the camera free. Unknown ids are
   *  skipped; an empty/all-unknown set is a no-op. */
  focus(ids: string[], mode: "lock" | "frame"): void;
  /** Zoom about the canvas center by `factor` (>1 in, <1 out), clamped to the
   *  same limits as wheel/pinch. Cancels an in-flight focus(). */
  zoomBy(factor: number): void;
  /** Snap the camera back to the whole-system framing setSystem() starts at.
   *  No-op until a system is loaded. */
  resetView(): void;
  /** Set the highlighted (ringed) body ids. Unknown ids are skipped. */
  setHighlight(ids: string[]): void;
  /** Restyle orbit lines (color/alpha/width/visibility). Partial: unset keys keep their current value. */
  setOrbitStyle(style: OrbitStyle): void;
  /** Draw one or more route overlays (ghost bodies + colored transfer arcs + node markers).
   *  Replaces any current routes; pass [] to clear. Fires no `onPointerMove`:
   *  clear your own route tooltip when you change the routes. */
  setRoutes(routeViews: RouteView[]): void;
  /** Convenience wrapper over setRoutes for a single route (or null to clear). */
  setRoute(routeView: RouteView | null): void;
  /** The renderer's current simulation time in days (advances while playing). */
  getCurrentDay(): number;
  /** Snap the simulation clock to an exact day. Positions update next frame.
   *  Cancels an `animateTo` in flight. */
  setTime(days: number): void;
  /** Advance the clock linearly to `day` over `durationMs` of wall-clock time,
   *  then leave it paused exactly on `day` and resolve. `timeScale` is ignored
   *  and left as it was; call `resume()` afterwards to keep playing.
   *
   *  Snaps to `day`, pauses and resolves at once when no system is loaded,
   *  when `day` is not after the current day, or when `durationMs` is not
   *  above 0. With no system loaded, the next `setSystem(system)` keeps that
   *  day and stays paused.
   *
   *  Another `animateTo`, or `setTime`, `pause`, `resume`, `setSystem(null)`
   *  or `dispose`, cancels it: the clock stays where it had got to and the
   *  promise still resolves (it never rejects). A body swap with
   *  `setSystem(system)` does not cancel it.
   *
   *  Browsers stop frames in a hidden tab, so the promise can stay pending
   *  until the tab is visible again. Use it for presentation only; never make
   *  game logic wait on it. */
  animateTo(day: number, durationMs: number): Promise<void>;
  /** Heliocentric AU to px from the canvas's top-left, at the current camera.
   *  Agrees with where the draw hooks put that AU point. */
  toCanvas(au: { x: number; y: number }): { x: number; y: number };
  /** Inverse of `toCanvas`: px from the canvas's top-left to heliocentric AU. */
  toAu(canvas: { x: number; y: number }): { x: number; y: number };
  dispose(): void;
}

/** Draw in pixels inside a draw hook. The hooks draw in AU, which suits rings
 *  and cones but not text or glyphs that keep their size at every zoom. Inside
 *  `draw` the origin is `posAu` and one unit is one CSS pixel: the engine
 *  sizes the canvas to its container in CSS pixels and does not scale it by
 *  `devicePixelRatio`. Pass `frame.pxPerAu` from the hook. The context is
 *  saved before `draw` and restored after it, also when `draw` throws. */
export function drawAtPx(
  ctx: CanvasRenderingContext2D,
  pxPerAu: number,
  posAu: { x: number; y: number },
  draw: () => void,
): void {
  ctx.save();
  ctx.translate(posAu.x, posAu.y);
  ctx.scale(1 / pxPerAu, 1 / pxPerAu);
  try {
    draw();
  } finally {
    ctx.restore();
  }
}

export function createCanvasOrrery(
  container: HTMLElement,
  opts: CanvasOrreryOptions = {},
): CanvasOrreryHandle {
  if (!container) {
    throw new Error("createCanvasOrrery: container element is required");
  }

  const canvas = document.createElement("canvas");
  canvas.width = container.clientWidth || globalThis.innerWidth;
  canvas.height = container.clientHeight || globalThis.innerHeight;
  container.appendChild(canvas);
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;

  let cam = { x: 0, y: 0, scale: 1 };
  const MIN_SCALE = 0.01;
  const MAX_SCALE = 500;
  const clampScale = (scale: number) =>
    Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
  let animObjects: AnimObj[] = [];
  let animObjectsById: Record<string, AnimObj> = {};
  // Where the bodies are: positions come from here, never from maths in here.
  let ephemeris: Ephemeris | null = null;
  let starfield: { x: number; y: number }[] = [];
  let highlightIds: Set<string> = new Set();
  const orbitStyle: Required<OrbitStyle> = {
    planet: "#1a3a6a",
    moon: "#0a2a2a",
    width: 1,
    visible: true,
  };
  function setOrbitStyle(style: OrbitStyle) {
    // Skip undefined: assigning it would hide the lines (visible) or be ignored
    // by the canvas (color/width), leaving whatever was last drawn.
    for (const [key, value] of Object.entries(style)) {
      if (value !== undefined) Object.assign(orbitStyle, { [key]: value });
    }
  }
  setOrbitStyle(opts.orbitStyle ?? {});
  let currentRoutes: RouteView[] = [];
  let hoveredRouteId: string | null = null;
  // Marching-chevron animation: subtle directional flow along route legs.
  // Tunables — spacing/size are screen px (divided by scale); speed is spacings/sec.
  const CHEVRON_SPACING_PX = 46;
  const CHEVRON_ARM_PX = 5;
  const CHEVRON_SPEED = 0.5; // ~23 px/sec of flow at this spacing — deliberately gentle
  let routePhase = 0;
  let elapsedDays = 0;
  let lastTime: number | null = null;
  let paused = false;
  let timeScale = 1;
  // animateTo() in flight. `start` is the timestamp of the first frame after
  // the call, so time spent with no frames (hidden tab) is not counted.
  let clockAnim: {
    from: number;
    to: number;
    durationMs: number;
    start: number | null;
    resolve: () => void;
  } | null = null;
  let flyState:
    | {
      startX: number;
      startY: number;
      startScale: number;
      endX: number;
      endY: number;
      targetScale: number | null;
      lockTargets: string[];
      progress: number;
    }
    | null = null;
  let lockedTargets: string[] = [];
  let rafId = 0;
  let currentSeed = 0;

  let dragStart: { x: number; y: number } | null = null;
  let camAtDrag: { x: number; y: number } | null = null;
  let touchCache: Record<number, { x: number; y: number }> = {};
  let pinchStartDist: number | null = null;
  let pinchStartScale = 1;
  let pinchMidWorld: { x: number; y: number } | null = null;

  function screenToWorld(sx: number, sy: number) {
    return {
      x: (sx - canvas.width / 2) / cam.scale + cam.x,
      y: (sy - canvas.height / 2) / cam.scale + cam.y,
    };
  }

  function breakLock() {
    const wasLocking = lockedTargets.length > 0 ||
      (flyState?.lockTargets.length ?? 0) > 0;
    lockedTargets = [];
    if (flyState) flyState.lockTargets = [];
    if (wasLocking) opts.onLockBreak?.();
  }

  // Sort routes for hit testing so they match visual draw priority: routes drawn on top
  // (later in draw order) win distance ties. Within pure roles: soonest > fastest > cheapest.
  // The currently-hovered route is always first so hover is sticky (prevents flicker).
  function routesForHit(): RouteView[] {
    return [...currentRoutes].sort((a, b) => {
      const rank = (r: RouteView): number => {
        if (r.role === "soonest") return 3;
        if (r.role === "fastest") return 2;
        if (r.role === "cheapest") return 1;
        return 0;
      };
      return rank(b) - rank(a);
    });
  }

  function toAu(p: { x: number; y: number }) {
    const w = screenToWorld(p.x, p.y);
    return { x: w.x / AU_SCALE, y: w.y / AU_SCALE };
  }
  function toCanvas(au: { x: number; y: number }) {
    return {
      x: (au.x * AU_SCALE - cam.x) * cam.scale + canvas.width / 2,
      y: (au.y * AU_SCALE - cam.y) * cam.scale + canvas.height / 2,
    };
  }

  /** Client (viewport) px to px from the canvas's top-left. Call once per
   *  event and reuse for every touch in it. */
  function canvasPointOf() {
    const rect = canvas.getBoundingClientRect();
    return (p: { clientX: number; clientY: number }) => ({
      x: p.clientX - rect.left,
      y: p.clientY - rect.top,
    });
  }

  /** The one hit test: tap and hover both report what this returns. */
  function pointerInfo(p: { x: number; y: number }): PointerInfo {
    const info = { au: toAu(p), canvas: { x: p.x, y: p.y } };
    const { x: wx, y: wy } = screenToWorld(p.x, p.y);
    const MIN_HIT = 20 / cam.scale;
    const target = hitTestRoutes(routesForHit(), wx, wy, MIN_HIT);
    if (target) return { ...info, hit: { kind: "route", target } };
    let best: AnimObj | null = null, bestDist = Infinity;
    for (const obj of animObjects) {
      const d = Math.hypot(obj.worldX - wx, obj.worldY - wy);
      const hitR = Math.max(MIN_HIT, obj.visualR);
      if (d < hitR && d < bestDist) {
        best = obj;
        bestDist = d;
      }
    }
    return { ...info, hit: best ? { kind: "body", id: best.id } : null };
  }

  const onMouseDown = (e: MouseEvent) => {
    dragStart = canvasPointOf()(e);
    camAtDrag = { x: cam.x, y: cam.y };
  };
  const onMouseMove = (e: MouseEvent) => {
    const p = canvasPointOf()(e);
    // Hover (skip while dragging: that's a camera pan).
    if (!dragStart) {
      const info = pointerInfo(p);
      hoveredRouteId = info.hit?.kind === "route"
        ? info.hit.target.routeId
        : null;
      opts.onPointerMove?.(info);
      return;
    }
    breakLock();
    cam.x = camAtDrag!.x - (p.x - dragStart.x) / cam.scale;
    cam.y = camAtDrag!.y - (p.y - dragStart.y) / cam.scale;
  };
  const onMouseUp = (e: MouseEvent) => {
    const p = canvasPointOf()(e);
    if (
      dragStart && Math.abs(p.x - dragStart.x) < 4 &&
      Math.abs(p.y - dragStart.y) < 4
    ) {
      opts.onTap?.(pointerInfo(p));
    }
    dragStart = null;
  };
  const onMouseLeave = () => {
    dragStart = null;
    hoveredRouteId = null;
    opts.onPointerMove?.(null);
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    breakLock();
    const factor = e.deltaY < 0 ? 1.1 : 0.909;
    const p = canvasPointOf()(e);
    const before = screenToWorld(p.x, p.y);
    cam.scale = clampScale(cam.scale * factor);
    const after = screenToWorld(p.x, p.y);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
  };
  const onTouchStart = (e: TouchEvent) => {
    e.preventDefault();
    const toPoint = canvasPointOf();
    for (const t of Array.from(e.changedTouches)) {
      touchCache[t.identifier] = toPoint(t);
    }
    const pts = Object.values(touchCache);
    if (pts.length === 2) {
      pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartScale = cam.scale;
      pinchMidWorld = screenToWorld(
        (pts[0].x + pts[1].x) / 2,
        (pts[0].y + pts[1].y) / 2,
      );
      dragStart = null;
    } else if (pts.length === 1) {
      dragStart = { x: pts[0].x, y: pts[0].y };
      camAtDrag = { x: cam.x, y: cam.y };
    }
  };
  const onTouchMove = (e: TouchEvent) => {
    e.preventDefault();
    breakLock();
    const toPoint = canvasPointOf();
    for (const t of Array.from(e.changedTouches)) {
      touchCache[t.identifier] = toPoint(t);
    }
    const pts = Object.values(touchCache);
    if (pts.length === 2 && pinchStartDist !== null && pinchMidWorld) {
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      cam.scale = clampScale(pinchStartScale * dist / pinchStartDist);
      const after = screenToWorld(
        (pts[0].x + pts[1].x) / 2,
        (pts[0].y + pts[1].y) / 2,
      );
      cam.x += pinchMidWorld.x - after.x;
      cam.y += pinchMidWorld.y - after.y;
    } else if (pts.length === 1 && dragStart && camAtDrag) {
      cam.x = camAtDrag.x - (pts[0].x - dragStart.x) / cam.scale;
      cam.y = camAtDrag.y - (pts[0].y - dragStart.y) / cam.scale;
    }
  };
  const onTouchEnd = (e: TouchEvent) => {
    const wasSingle = Object.keys(touchCache).length === 1;
    for (const t of Array.from(e.changedTouches)) {
      delete touchCache[t.identifier];
    }
    pinchStartDist = null;
    if (wasSingle && e.changedTouches.length === 1) {
      const p = canvasPointOf()(e.changedTouches[0]);
      if (
        dragStart && Math.abs(p.x - dragStart.x) < 10 &&
        Math.abs(p.y - dragStart.y) < 10
      ) {
        opts.onTap?.(pointerInfo(p));
      }
    }
    if (Object.keys(touchCache).length === 0) dragStart = null;
  };
  const onTouchCancel = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      delete touchCache[t.identifier];
    }
    pinchStartDist = null;
    dragStart = null;
  };
  const onResize = () => {
    canvas.width = container.clientWidth || globalThis.innerWidth;
    canvas.height = container.clientHeight || globalThis.innerHeight;
    ctx.imageSmoothingEnabled = false;
    if (currentSeed) {
      starfield = buildStarfield(currentSeed, canvas.width, canvas.height);
    }
  };

  canvas.addEventListener("mousedown", onMouseDown);
  canvas.addEventListener("mousemove", onMouseMove);
  canvas.addEventListener("mouseup", onMouseUp);
  canvas.addEventListener("mouseleave", onMouseLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("touchstart", onTouchStart, { passive: false });
  canvas.addEventListener("touchmove", onTouchMove, { passive: false });
  canvas.addEventListener("touchend", onTouchEnd);
  canvas.addEventListener("touchcancel", onTouchCancel);
  globalThis.addEventListener("resize", onResize);

  function easeInOutCubic(t: number) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  function mulberry32(seed: number) {
    return function () {
      seed |= 0;
      seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function buildStarfield(systemSeed: number, w: number, h: number) {
    const rand = mulberry32(systemSeed);
    const dots: { x: number; y: number }[] = [];
    for (let i = 0; i < 250; i++) {
      dots.push({ x: Math.floor(rand() * w), y: Math.floor(rand() * h) });
    }
    return dots;
  }
  function applyTransform() {
    ctx.setTransform(
      cam.scale,
      0,
      0,
      cam.scale,
      canvas.width / 2 - cam.x * cam.scale,
      canvas.height / 2 - cam.y * cam.scale,
    );
  }
  function drawStarfield() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#ffffff44";
    for (const dot of starfield) ctx.fillRect(dot.x, dot.y, 1, 1);
  }
  function drawOrbits() {
    // Canvas ignores a non-positive lineWidth and would reuse the last one.
    if (!orbitStyle.visible || !(orbitStyle.width > 0)) return;
    ctx.lineWidth = orbitStyle.width / cam.scale;
    for (const obj of animObjects) {
      if (obj.type === "star") continue;
      const parent = obj.parentId ? animObjectsById[obj.parentId] : null;
      const px = parent ? parent.worldX : 0;
      const py = parent ? parent.worldY : 0;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(obj.periapsisAngle);
      ctx.beginPath();
      ctx.ellipse(-obj.c, 0, obj.a, obj.b, 0, 0, Math.PI * 2);
      ctx.strokeStyle = obj.parentId ? orbitStyle.moon : orbitStyle.planet;
      ctx.stroke();
      ctx.restore();
    }
  }
  function drawBodies() {
    for (const obj of animObjects) {
      if (highlightIds.has(obj.id)) {
        const r = Math.max(2 / cam.scale, obj.visualR);
        ctx.save();
        ctx.translate(obj.worldX, obj.worldY);
        ctx.beginPath();
        ctx.arc(0, 0, r + 4 / cam.scale, 0, Math.PI * 2);
        ctx.strokeStyle = "#7fdfff";
        ctx.lineWidth = 2.5 / cam.scale;
        ctx.stroke();
        ctx.restore();
      }
      if (obj.type === "star") {
        const r = Math.max(2 / cam.scale, obj.visualR);
        ctx.beginPath();
        ctx.arc(obj.worldX, obj.worldY, r, 0, Math.PI * 2);
        ctx.fillStyle = SPECTRAL_STAR_COLOR[
          (obj.data as { spectralType?: string }).spectralType ?? "G"
        ] ?? "#fff5b0";
        ctx.fill();
        ctx.strokeStyle = STAR_BORDER;
        ctx.lineWidth = 1 / cam.scale;
        ctx.stroke();
        continue;
      }
      drawBody(ctx, obj, cam.scale);
    }
  }

  function drawRoute() {
    if (currentRoutes.length === 0) return;
    ctx.save(); // isolate route styling (stroke/fill/lineWidth) from the rest of the frame

    // Draw balanced routes first, pure routes on top, hovered route always last (topmost).
    const ordered = [...currentRoutes].sort((a, b) => {
      const rank = (
        rv: typeof a,
      ) => (rv.id === hoveredRouteId ? 2 : isPureRole(rv.role) ? 1 : 0);
      return rank(a) - rank(b);
    });

    for (const route of ordered) {
      const color = route.color ?? "#ffd633";
      const hovered = route.id === hoveredRouteId;
      const balanced = !isPureRole(route.role);
      // Balanced routes recede (thinner, translucent) unless hovered; hovered routes thicken.
      const arcWidth = (hovered ? 3 : balanced ? 1.2 : 2) / cam.scale;
      const arcAlpha = hovered ? 1 : balanced ? 0.5 : 1;

      // Ghost bodies: faint body-tinted discs at the route's times.
      ctx.save();
      ctx.globalAlpha = 0.35;
      for (const g of route.ghosts) {
        const r = Math.max(2 / cam.scale, g.visualR);
        ctx.beginPath();
        ctx.arc(g.x, g.y, r, 0, Math.PI * 2);
        ctx.fillStyle = GHOST_COLORS[g.type] ?? "#ffffff";
        ctx.fill();
      }
      ctx.restore();

      // Transfer arcs (route color).
      ctx.save();
      ctx.globalAlpha = arcAlpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = arcWidth;
      for (const leg of route.legs) {
        if (leg.points.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(leg.points[0].x, leg.points[0].y);
        for (let i = 1; i < leg.points.length; i++) {
          ctx.lineTo(leg.points[i].x, leg.points[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Marching chevrons: subtle arrows flowing toward the destination (direction of travel).
      ctx.save();
      const spacing = CHEVRON_SPACING_PX / cam.scale;
      const arm = CHEVRON_ARM_PX / cam.scale;
      const spread = 2.5; // arms angled back from the tip (~143°)
      ctx.lineWidth = 1.4 / cam.scale;
      ctx.globalAlpha = 0.85 * arcAlpha;
      for (const leg of route.legs) {
        for (const c of chevronsAlong(leg.points, spacing, routePhase)) {
          ctx.beginPath();
          ctx.moveTo(
            c.x + Math.cos(c.angle + spread) * arm,
            c.y + Math.sin(c.angle + spread) * arm,
          );
          ctx.lineTo(c.x, c.y);
          ctx.lineTo(
            c.x + Math.cos(c.angle - spread) * arm,
            c.y + Math.sin(c.angle - spread) * arm,
          );
          ctx.stroke();
        }
      }
      ctx.restore();

      // Node markers: filled dot for depart/arrive, hollow ring for flyby.
      for (const n of route.nodes) {
        const r = 4 / cam.scale;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        if (n.kind === "flyby") {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5 / cam.scale;
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  function buildAnimObjects(system: SolarSystem): AnimObj[] {
    const objs: AnimObj[] = [];
    objs.push({
      id: system.star.id,
      type: "star",
      data: system.star as unknown as Record<string, unknown>,
      worldX: 0,
      worldY: 0,
      visualR: visualRadius(system.star.radius * SOLAR_TO_EARTH_RADII),
      a: 0,
      b: 0,
      c: 0,
      periapsisAngle: 0,
      parentId: null,
    });
    const sorted = [...system.objects].sort((a, b) =>
      a.orbitRadius - b.orbitRadius
    );
    for (const obj of sorted) {
      const p = orbitParams(obj.orbitRadius, obj.eccentricity);
      objs.push({
        id: obj.id,
        type: obj.type,
        data: obj as unknown as Record<string, unknown>,
        a: p.a,
        b: p.b,
        c: p.c,
        periapsisAngle: obj.periapsisAngle ?? 0,
        parentId: null,
        worldX: 0,
        worldY: 0,
        visualR: visualRadius(obj.radius),
      });
      for (const moon of obj.moons ?? []) {
        const mp = orbitParams(moon.orbitRadius, moon.eccentricity);
        objs.push({
          id: moon.id,
          type: moon.type,
          data: moon as unknown as Record<string, unknown>,
          a: mp.a,
          b: mp.b,
          c: mp.c,
          periapsisAngle: moon.periapsisAngle ?? 0,
          parentId: obj.id,
          worldX: 0,
          worldY: 0,
          visualR: visualRadius(moon.radius),
        });
      }
    }
    return objs;
  }

  function updatePositions() {
    if (!ephemeris) return;
    for (const obj of animObjects) {
      const au = ephemeris.at({ kind: "body", id: obj.id }, elapsedDays);
      obj.worldX = au.x * AU_SCALE;
      obj.worldY = au.y * AU_SCALE;
    }
  }

  function focus(ids: string[], mode: "lock" | "frame") {
    const objs = ids
      .map((id) => animObjectsById[id])
      .filter((o): o is AnimObj => Boolean(o));
    if (objs.length === 0) return;
    const pts = objs.map((o) => [o.worldX, o.worldY]);
    const center = centroidOf(pts);
    const maxVisualR = Math.max(...objs.map((o) => o.visualR));
    const radius = enclosingRadius(pts, center) + maxVisualR;
    const minDim = Math.min(canvas.width, canvas.height);
    const targetScale = clampScale(
      (minDim / 2) * 0.4 / Math.max(radius, 1e-6),
    );
    flyState = {
      startX: cam.x,
      startY: cam.y,
      startScale: cam.scale,
      endX: center[0],
      endY: center[1],
      targetScale,
      lockTargets: mode === "lock" ? objs.map((o) => o.id) : [],
      progress: 0,
    };
    lockedTargets = [];
  }

  /** Frame the whole system (star-centered, outermost orbit inside the view). */
  function fitSystem() {
    const maxR = Math.max(
      1,
      ...animObjects.filter((o) => o.parentId === null && o.type !== "star")
        .map((o) => o.a + Math.abs(o.c)),
    );
    cam = {
      x: 0,
      y: 0,
      scale: Math.min(canvas.width, canvas.height) / 2 / maxR * 0.8,
    };
  }

  /** Zoom about the canvas center — the button/keyboard analog of the wheel.
   *  Cancels an in-flight focus() so an explicit zoom always wins. */
  function zoomBy(factor: number) {
    breakLock();
    flyState = null;
    // The canvas center maps to (cam.x, cam.y) at every scale, so zooming
    // about it needs no pan correction (unlike the wheel/pinch anchors).
    cam.scale = clampScale(cam.scale * factor);
  }

  /** Snap the camera back to the whole-system framing setSystem() starts at. */
  function resetView() {
    breakLock();
    flyState = null;
    if (animObjects.length > 0) fitSystem();
  }

  function setHighlight(ids: string[]) {
    highlightIds = new Set(ids.filter((id) => id in animObjectsById));
  }

  /** Stop an animateTo() where it is and resolve its promise. */
  function endClockAnim() {
    const done = clockAnim?.resolve;
    clockAnim = null;
    done?.();
  }

  function animate(time: number) {
    rafId = requestAnimationFrame(animate);
    if (clockAnim) {
      // Raw timestamps: the clamped delta below would stretch the duration.
      clockAnim.start ??= time;
      const t = (time - clockAnim.start) / clockAnim.durationMs;
      if (t >= 1) {
        elapsedDays = clockAnim.to;
        endClockAnim();
      } else {
        elapsedDays = clockAnim.from + (clockAnim.to - clockAnim.from) * t;
      }
    }
    if (lastTime === null) {
      lastTime = time;
      return;
    }
    const delta = Math.min((time - lastTime) / 1000, 0.1);
    lastTime = time;
    routePhase = (routePhase + delta * CHEVRON_SPEED) % 1; // flows even while sim is paused
    if (!paused) elapsedDays += delta * timeScale;
    updatePositions();
    if (flyState !== null) {
      flyState.progress = Math.min(flyState.progress + delta / FLY_DURATION, 1);
      const t = easeInOutCubic(flyState.progress);
      cam.x = flyState.startX + (flyState.endX - flyState.startX) * t;
      cam.y = flyState.startY + (flyState.endY - flyState.startY) * t;
      if (flyState.targetScale !== null) {
        const ls = Math.log(flyState.startScale);
        const lt = Math.log(flyState.targetScale);
        cam.scale = Math.exp(ls + (lt - ls) * t);
      }
      if (flyState.progress >= 1) {
        lockedTargets = flyState.lockTargets;
        flyState = null;
      }
    } else if (lockedTargets.length > 0) {
      let sx = 0;
      let sy = 0;
      for (const id of lockedTargets) {
        sx += animObjectsById[id].worldX;
        sy += animObjectsById[id].worldY;
      }
      cam.x = sx / lockedTargets.length;
      cam.y = sy / lockedTargets.length;
    }
    drawStarfield();
    applyTransform();
    drawOrbits();
    runHook(opts.drawUnderlay);
    drawBodies();
    drawRoute();
    runHook(opts.drawOverlay);
  }

  /** Call a consumer draw hook with the context in AU; the engine itself
   *  draws in world units (AU_SCALE per AU). */
  function runHook(hook: CanvasOrreryOptions["drawOverlay"]) {
    if (!hook) return;
    ctx.save();
    applyTransform();
    ctx.scale(AU_SCALE, AU_SCALE);
    hook(ctx, {
      day: elapsedDays,
      pxPerAu: cam.scale * AU_SCALE,
      width: canvas.width,
      height: canvas.height,
    });
    ctx.restore();
  }

  function clearScene() {
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    endClockAnim();
    animObjects = [];
    animObjectsById = {};
    ephemeris = null;
    starfield = [];
    highlightIds = new Set();
    hoveredRouteId = null;
    lastTime = null;
    flyState = null;
    lockedTargets = [];
    dragStart = null;
    camAtDrag = null;
    touchCache = {};
    pinchStartDist = null;
    clearBodyDispatchCaches();
  }

  /** Replace the bodies of a loaded system; the view, clock and loop carry on. */
  function swapBodies(system: SolarSystem) {
    animObjects = buildAnimObjects(system);
    ephemeris = createEphemeris(system);
    animObjectsById = Object.fromEntries(animObjects.map((o) => [o.id, o]));
    // A body can change under the same id (deposits shape asteroid art).
    clearBodyDispatchCaches();
    updatePositions();
    if (system.seed !== currentSeed) {
      currentSeed = system.seed;
      starfield = buildStarfield(system.seed, canvas.width, canvas.height);
    }
    const alive = (id: string) => id in animObjectsById;
    highlightIds = new Set([...highlightIds].filter(alive));
    const locking = () =>
      lockedTargets.length + (flyState?.lockTargets.length ?? 0) > 0;
    const wasLocking = locking();
    lockedTargets = lockedTargets.filter(alive);
    if (flyState) flyState.lockTargets = flyState.lockTargets.filter(alive);
    if (wasLocking && !locking()) opts.onLockBreak?.();
  }

  function setSystem(system: SolarSystem | null) {
    const loaded = animObjects.length > 0;
    if (system && loaded) {
      swapBodies(system);
      return;
    }
    clearScene();
    if (!system) {
      // Only `null` resets these; a first load keeps what was set before it.
      currentRoutes = [];
      elapsedDays = 0;
      paused = false;
      timeScale = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#666";
      ctx.font = "14px monospace";
      ctx.textAlign = "center";
      ctx.fillText(
        "No system loaded — generate one first",
        canvas.width / 2,
        canvas.height / 2,
      );
      return;
    }
    currentSeed = system.seed;
    animObjects = buildAnimObjects(system);
    ephemeris = createEphemeris(system);
    animObjectsById = Object.fromEntries(animObjects.map((o) => [o.id, o]));
    starfield = buildStarfield(system.seed, canvas.width, canvas.height);
    fitSystem();
    rafId = requestAnimationFrame(animate);
  }

  return {
    setSystem,
    setTimeScale(scale) {
      timeScale = scale;
    },
    pause() {
      endClockAnim();
      paused = true;
    },
    resume() {
      endClockAnim();
      paused = false;
    },
    focus,
    zoomBy,
    resetView,
    setHighlight,
    setOrbitStyle,
    setRoutes(routeViews) {
      currentRoutes = [...routeViews]; // copy so later caller mutation can't change the overlay
      hoveredRouteId = null;
    },
    setRoute(routeView) {
      currentRoutes = routeView ? [routeView] : [];
      hoveredRouteId = null;
    },
    getCurrentDay() {
      return elapsedDays;
    },
    setTime(days) {
      endClockAnim();
      elapsedDays = days;
    },
    animateTo(day, durationMs) {
      endClockAnim();
      paused = true; // the animation drives the clock; it ends paused
      // Negated `>` so a NaN snaps instead of never finishing.
      if (
        animObjects.length === 0 || !(day > elapsedDays) || !(durationMs > 0)
      ) {
        elapsedDays = day;
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        clockAnim = {
          from: elapsedDays,
          to: day,
          durationMs,
          start: null,
          resolve,
        };
      });
    },
    toCanvas,
    toAu,
    dispose() {
      clearScene();
      canvas.removeEventListener("mousedown", onMouseDown);
      canvas.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("mouseup", onMouseUp);
      canvas.removeEventListener("mouseleave", onMouseLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("touchstart", onTouchStart);
      canvas.removeEventListener("touchmove", onTouchMove);
      canvas.removeEventListener("touchend", onTouchEnd);
      canvas.removeEventListener("touchcancel", onTouchCancel);
      globalThis.removeEventListener("resize", onResize);
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    },
  };
}
