// Cosine palettes: color(t) = a + b * cos(2π (c t + d)). The same math runs in JS
// (attractors, curves, SVG export) and in GLSL (fractals), so exports match the screen.

export const PALETTES = {
  garden: { label: 'Garden', a: [0.45, 0.55, 0.4], b: [0.4, 0.35, 0.35], c: [1, 1, 1], d: [0.3, 0.1, 0.55], bg: [0.04, 0.06, 0.05] },
  aurora: { label: 'Aurora', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0.0, 0.33, 0.67], bg: [0.02, 0.02, 0.06] },
  ember: { label: 'Ember', a: [0.6, 0.3, 0.15], b: [0.4, 0.3, 0.2], c: [1, 1, 0.5], d: [0.0, 0.1, 0.2], bg: [0.05, 0.02, 0.02] },
  ocean: { label: 'Ocean', a: [0.2, 0.45, 0.6], b: [0.2, 0.35, 0.35], c: [1, 1, 1], d: [0.6, 0.55, 0.5], bg: [0.01, 0.03, 0.06] },
  ink: { label: 'Ink on paper', a: [0.25, 0.22, 0.2], b: [0.15, 0.13, 0.12], c: [1, 1, 1], d: [0, 0, 0], bg: [0.97, 0.95, 0.9], light: true },
};

export const PALETTE_IDS = Object.keys(PALETTES);

export function paletteColor(id, t, shift = 0) {
  const p = PALETTES[id] || PALETTES.garden;
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const v = p.a[i] + p.b[i] * Math.cos(2 * Math.PI * (p.c[i] * t + p.d[i] + shift));
    out[i] = Math.min(1, Math.max(0, v));
  }
  return out;
}

export function paletteBackground(id) {
  return (PALETTES[id] || PALETTES.garden).bg;
}

export function isLightPalette(id) {
  return Boolean((PALETTES[id] || PALETTES.garden).light);
}

export function toHex([r, g, b]) {
  const h = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** GLSL uniforms for the palette: vec3 a, b, c, d and the background. */
export function paletteUniforms(id) {
  const p = PALETTES[id] || PALETTES.garden;
  return { a: p.a, b: p.b, c: p.c, d: p.d, bg: p.bg, light: Boolean(p.light) };
}
