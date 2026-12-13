/** WCAG 2.x contrast helpers (used by /design to check tokens; no data logic). */

type RGB = [number, number, number];

export function parseColor(c: string): { rgb: RGB; a: number } {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(",").map(s => parseFloat(s));
    return { rgb: [p[0], p[1], p[2]], a: p[3] ?? 1 };
  }
  const n = parseInt(c.replace("#", ""), 16);
  return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], a: 1 };
}

/** Colour `top` (with alpha) composited over the opaque colour `under`. */
export function over(top: string, under: string): string {
  const t = parseColor(top), u = parseColor(under);
  const mix = t.rgb.map((v, i) => Math.round(v * t.a + u.rgb[i] * (1 - t.a)));
  return `#${mix.map(v => v.toString(16).padStart(2, "0")).join("")}`;
}

export function luminance(c: string): number {
  const { rgb } = parseColor(c);
  const [r, g, b] = rgb.map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
