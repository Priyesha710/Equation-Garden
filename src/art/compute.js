// CPU-side math: sampling curves, iterating attractors into density histograms, and
// evaluating fractals on a grid (for scoring and SVG export; the screen uses the GPU).

import { parse, compileJS } from '../math/parser.js';
import { mulberry32 } from '../math/random.js';
import { KINDS } from './spec.js';

const SLOTS = {
  curve: { t: 0, a: 1, b: 2, c: 3, d: 4 },
  attractor: { x: 0, y: 1, a: 2, b: 3, c: 4, d: 5 },
  fractal: { x: 0, y: 1, u: 2, v: 3, a: 4, b: 5, c: 6, d: 7 },
};

const cache = new Map();

/** Compile a spec's two formulas to closures (cached by kind and source). */
export function compileSpec(spec) {
  const key = `${spec.kind}\u0000${spec.fx}\u0000${spec.fy}`;
  let hit = cache.get(key);
  if (!hit) {
    const vars = KINDS[spec.kind].vars;
    const slots = SLOTS[spec.kind];
    hit = {
      fx: compileJS(parse(spec.fx, { vars }), slots),
      fy: compileJS(parse(spec.fy, { vars }), slots),
      slots,
    };
    if (cache.size > 64) cache.clear();
    cache.set(key, hit);
  }
  return hit;
}

function slotArray(spec) {
  const slots = SLOTS[spec.kind];
  const s = new Float64Array(Object.keys(slots).length);
  s[slots.a] = spec.params.a;
  s[slots.b] = spec.params.b;
  s[slots.c] = spec.params.c;
  s[slots.d] = spec.params.d;
  return s;
}

// ------------------------------------------------------------------ curves

/** Sample a curve. Returns { xs, ys, bounds } with NaN where the curve is undefined. */
export function curvePoints(spec, samples = spec.samples) {
  const { fx, fy } = compileSpec(spec);
  const s = slotArray(spec);
  const xs = new Float64Array(samples);
  const ys = new Float64Array(samples);
  const bounds = emptyBounds();
  const step = (spec.t1 - spec.t0) / (samples - 1);
  for (let i = 0; i < samples; i++) {
    s[0] = spec.t0 + step * i;
    let x = fx(s), y = fy(s);
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e9 || Math.abs(y) > 1e9) { x = NaN; y = NaN; }
    xs[i] = x; ys[i] = y;
    if (x === x) grow(bounds, x, y);
  }
  return { xs, ys, bounds };
}

// --------------------------------------------------------------- attractors

/** Iterate the map; call visit(x, y) for each point. Restarts the orbit if it escapes. */
function iterateAttractor(spec, count, visit) {
  const { fx, fy } = compileSpec(spec);
  const s = slotArray(spec);
  const rand = mulberry32(spec.seed);
  let x = rand() * 0.2 - 0.1, y = rand() * 0.2 - 0.1;
  let restarts = 0;
  let warm = 100;
  for (let i = 0; i < count + warm; i++) {
    s[0] = x; s[1] = y;
    const nx = fx(s), ny = fy(s);
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || Math.abs(nx) > 1e6 || Math.abs(ny) > 1e6) {
      if (++restarts > 50) return { escaped: true };
      x = rand() * 0.2 - 0.1; y = rand() * 0.2 - 0.1;
      warm = i + 100;
      continue;
    }
    x = nx; y = ny;
    if (i >= warm) visit(x, y);
  }
  return { escaped: false };
}

/** Bounds of the attractor, from a short orbit, padded a little. */
export function attractorBounds(spec, sample = 20000) {
  const b = emptyBounds();
  const r = iterateAttractor(spec, sample, (x, y) => grow(b, x, y));
  if (r.escaped || !isFiniteBounds(b)) return null;
  return pad(b, 0.04);
}

/**
 * Accumulate the attractor into a w×h density histogram over the given view.
 * Returns { hist, max, escaped }.
 */
export function attractorHistogram(spec, w, h, view, points = spec.points) {
  const hist = new Float32Array(w * h);
  const { x0, y0, sx, sy } = viewTransform(view, w, h);
  let max = 0;
  const r = iterateAttractor(spec, points, (x, y) => {
    const px = ((x - x0) * sx) | 0;
    const py = ((y0 - y) * sy) | 0;
    if (px >= 0 && px < w && py >= 0 && py < h) {
      const v = ++hist[py * w + px];
      if (v > max) max = v;
    }
  });
  return { hist, max, escaped: r.escaped };
}

// ------------------------------------------------------------------ fractals

/**
 * Escape-time values on a w×h grid over the view: a smooth iteration count where
 * the point escapes, or -1 where it stays bounded for spec.iter steps.
 */
export function fractalGrid(spec, w, h, view, iter = spec.iter, bailout = spec.bailout) {
  const { fx, fy } = compileSpec(spec);
  const s = slotArray(spec);
  const out = new Float32Array(w * h);
  const { x0, y0, sx, sy } = viewTransform(view, w, h);
  const bail = bailout * bailout;
  const pixelInit = spec.init === 'pixel';
  for (let py = 0; py < h; py++) {
    const v = y0 - (py + 0.5) / sy;
    for (let px = 0; px < w; px++) {
      const u = x0 + (px + 0.5) / sx;
      let x = pixelInit ? u : 0, y = pixelInit ? v : 0;
      s[2] = u; s[3] = v;
      let n = 0, escaped = false, r2 = 0;
      for (; n < iter; n++) {
        s[0] = x; s[1] = y;
        const nx = fx(s), ny = fy(s);
        x = nx; y = ny;
        r2 = x * x + y * y;
        if (!(r2 <= bail)) { escaped = true; break; } // NaN escapes too
      }
      out[py * w + px] = escaped ? smoothCount(n, r2) : -1;
    }
  }
  return out;
}

/** Normalized smooth escape count, the same formula the shader uses. */
export function smoothCount(n, r2) {
  if (!Number.isFinite(r2) || r2 <= 1) return n;
  const ll = Math.log2(Math.max(1.0001, 0.5 * Math.log2(r2)));
  return Math.max(0, n + 1 - Math.min(ll, 4));
}

// ------------------------------------------------------------------ views

export function emptyBounds() {
  return { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
}

function grow(b, x, y) {
  if (x < b.minX) b.minX = x;
  if (x > b.maxX) b.maxX = x;
  if (y < b.minY) b.minY = y;
  if (y > b.maxY) b.maxY = y;
}

export function isFiniteBounds(b) {
  return [b.minX, b.maxX, b.minY, b.maxY].every(Number.isFinite);
}

function pad(b, f) {
  const dx = (b.maxX - b.minX) * f || 0.1;
  const dy = (b.maxY - b.minY) * f || 0.1;
  return { minX: b.minX - dx, maxX: b.maxX + dx, minY: b.minY - dy, maxY: b.maxY + dy };
}

export function unionBounds(a, b) {
  if (!a) return b;
  if (!b) return a;
  return {
    minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX),
    minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY),
  };
}

/** A view ({cx, cy, scale = half the visible height}) that fits the bounds. */
export function fitView(bounds, aspect, padding = 0.08) {
  if (!bounds || !isFiniteBounds(bounds)) return { cx: 0, cy: 0, scale: 1.5 };
  const w = Math.max(bounds.maxX - bounds.minX, 1e-9);
  const h = Math.max(bounds.maxY - bounds.minY, 1e-9);
  const half = Math.max(h / 2, w / 2 / aspect) * (1 + padding);
  return { cx: (bounds.minX + bounds.maxX) / 2, cy: (bounds.minY + bounds.maxY) / 2, scale: half };
}

/** World→pixel mapping for a w×h canvas (y up in world, down in pixels). */
export function viewTransform(view, w, h) {
  const halfH = view.scale;
  const halfW = view.scale * (w / h);
  return { x0: view.cx - halfW, y0: view.cy + halfH, sx: w / (2 * halfW), sy: h / (2 * halfH) };
}
