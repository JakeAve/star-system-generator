/**
 * Minimal DOM/canvas stand-ins so createCanvasOrrery can run under `deno test`.
 * The 2D context is a lenient recording proxy: every method call is appended to
 * `calls` and returns another lenient proxy (so gradient builders etc. chain);
 * property writes are stored and read back, and save()/restore() snapshot and
 * put back those properties like a real context. requestAnimationFrame is queued —
 * tests advance the render loop explicitly with pumpFrame().
 */
export interface RecordedCall {
  method: string;
  args: unknown[];
  /** Context state when the call was made; undefined until first assigned. */
  strokeStyle?: unknown;
  lineWidth?: unknown;
}

export interface FakeDom {
  container: HTMLElement;
  calls: RecordedCall[];
  /** Canvas event listeners captured by type ("mousedown", "mouseup", ...). */
  listeners: Map<string, (e: unknown) => void>;
  /** Where the canvas sits in the viewport; mutate to offset it. */
  canvasRect: { left: number; top: number };
  /** Run the currently queued animation-frame callbacks once. */
  pumpFrame(timeMs: number): void;
  /** Restore the patched globals. Always call in a finally block. */
  restore(): void;
}

function lenientProxy(calls: RecordedCall[]): Record<string | symbol, unknown> {
  const target: Record<string | symbol, unknown> = {};
  const saved: Record<string | symbol, unknown>[] = [];
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      return (...args: unknown[]) => {
        if (prop === "save") saved.push({ ...t });
        if (prop === "restore" && saved.length > 0) {
          for (const key of Reflect.ownKeys(t)) delete t[key];
          Object.assign(t, saved.pop());
        }
        calls.push({
          method: String(prop),
          args,
          strokeStyle: t.strokeStyle,
          lineWidth: t.lineWidth,
        });
        return lenientProxy(calls);
      };
    },
    set(t, prop, value) {
      t[prop] = value;
      return true;
    },
  });
}

export function installFakeDom(): FakeDom {
  const calls: RecordedCall[] = [];
  const listeners = new Map<string, (e: unknown) => void>();
  let pending: FrameRequestCallback[] = [];
  const ctx = lenientProxy(calls);
  const canvasRect = { left: 0, top: 0 };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
    getBoundingClientRect: () => canvasRect,
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      listeners.set(type, fn);
    },
    removeEventListener: () => {},
    parentNode: null,
  };
  const container = {
    clientWidth: 800,
    clientHeight: 600,
    appendChild: () => {},
  } as unknown as HTMLElement;
  const g = globalThis as Record<string, unknown>;
  const saved = {
    document: g.document,
    requestAnimationFrame: g.requestAnimationFrame,
    cancelAnimationFrame: g.cancelAnimationFrame,
  };
  g.document = { createElement: () => canvas };
  g.requestAnimationFrame = (cb: FrameRequestCallback) => {
    pending.push(cb);
    return pending.length;
  };
  g.cancelAnimationFrame = () => {
    pending = [];
  };
  return {
    container,
    calls,
    listeners,
    canvasRect,
    pumpFrame(timeMs) {
      const cbs = pending;
      pending = [];
      for (const cb of cbs) cb(timeMs);
    },
    restore() {
      g.document = saved.document;
      g.requestAnimationFrame = saved.requestAnimationFrame;
      g.cancelAnimationFrame = saved.cancelAnimationFrame;
    },
  };
}
