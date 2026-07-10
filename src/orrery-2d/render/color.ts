export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): RgbColor {
  const c = hex.replace("#", "");
  return {
    r: parseInt(c.slice(0, 2), 16),
    g: parseInt(c.slice(2, 4), 16),
    b: parseInt(c.slice(4, 6), 16),
  };
}

export function rgbToCss(c: RgbColor): string {
  return `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;
}

/** Brightness-only adjustment — same hue/saturation, different lightness. */
export function tint(c: RgbColor, amount: number): RgbColor {
  const clampByte = (v: number) => Math.max(0, Math.min(255, v));
  return {
    r: clampByte(c.r + amount),
    g: clampByte(c.g + amount),
    b: clampByte(c.b + amount),
  };
}

function rgbToHsl(c: RgbColor): { h: number; s: number; l: number } {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = 60 * (((g - b) / d) % 6);
  else if (max === g) h = 60 * ((b - r) / d + 2);
  else h = 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): RgbColor {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) {
    r = c;
    g = x;
    b = 0;
  } else if (h < 120) {
    r = x;
    g = c;
    b = 0;
  } else if (h < 180) {
    r = 0;
    g = c;
    b = x;
  } else if (h < 240) {
    r = 0;
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    g = 0;
    b = c;
  } else {
    r = c;
    g = 0;
    b = x;
  }
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

/** True hue rotation (distinct from `tint`'s brightness-only shift) — keeps
 * saturation/lightness, rotates hue by `degrees`. Used for small per-body
 * color variance (e.g. gas-giant atmospheric-chemistry drift) layered on
 * top of a category's base color. */
export function hueShift(c: RgbColor, degrees: number): RgbColor {
  const { h, s, l } = rgbToHsl(c);
  const shifted = (h + degrees + 360) % 360;
  return hslToRgb(shifted, s, l);
}
