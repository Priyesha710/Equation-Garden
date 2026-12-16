// An artwork is a small, JSON-serializable "spec": its kind, its formulas, its
// parameters and a seed. Everything needed to regrow it exactly, and nothing else.

import { parse, FormulaError } from '../math/parser.js';
import { isValidSeed, mulberry32, randomSeed } from '../math/random.js';
import { PALETTE_IDS } from './palette.js';

export const KINDS = {
  curve: {
    label: 'Curve',
    blurb: 'A point traces x(t), y(t) as t runs from start to end: Lissajous figures, spirals, roses.',
    xLabel: 'x(t) =', yLabel: 'y(t) =',
    vars: ['t', 'a', 'b', 'c', 'd'],
  },
  attractor: {
    label: 'Attractor',
    blurb: 'Apply the map (x, y) → (x′, y′) hundreds of thousands of times and plot every point visited.',
    xLabel: 'x′ =', yLabel: 'y′ =',
    vars: ['x', 'y', 'a', 'b', 'c', 'd'],
  },
  fractal: {
    label: 'Fractal',
    blurb: 'For each pixel (u, v), repeat (x, y) → (x′, y′) and color by how fast the point escapes.',
    xLabel: 'x′ =', yLabel: 'y′ =',
    vars: ['x', 'y', 'u', 'v', 'a', 'b', 'c', 'd'],
  },
};

export const PARAMS = ['a', 'b', 'c', 'd'];

export const LIMITS = {
  title: 80,
  param: 100,
  curve: { samples: [200, 20000], t: 10000 },
  attractor: { points: [10000, 3000000] },
  fractal: { iter: [10, 1000], bailout: [2, 10000] },
  view: { scale: [1e-12, 1e6], center: 1e6 },
};

const num = (v, fallback, min = -Infinity, max = Infinity) => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export function defaultRanges() {
  return { a: [-3, 3], b: [-3, 3], c: [-3, 3], d: [-3, 3] };
}

/**
 * Turn untrusted input (a saved row, a URL, a remix) into a valid spec, or throw.
 * Formulas are parsed here too, so a spec that passes always compiles.
 */
export function sanitizeSpec(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Not an artwork.');
  const kind = Object.prototype.hasOwnProperty.call(KINDS, raw.kind) ? raw.kind : null;
  if (!kind) throw new Error('Unknown artwork kind.');
  const fx = typeof raw.fx === 'string' ? raw.fx.slice(0, 300) : '';
  const fy = typeof raw.fy === 'string' ? raw.fy.slice(0, 300) : '';
  for (const f of [fx, fy]) parse(f, { vars: KINDS[kind].vars }); // throws FormulaError

  const params = {};
  const ranges = {};
  const rawRanges = raw.ranges && typeof raw.ranges === 'object' ? raw.ranges : {};
  for (const p of PARAMS) {
    params[p] = num(raw.params?.[p], 0, -LIMITS.param, LIMITS.param);
    const r = Array.isArray(rawRanges[p]) ? rawRanges[p] : defaultRanges()[p];
    let lo = num(r[0], -3, -LIMITS.param, LIMITS.param);
    let hi = num(r[1], 3, -LIMITS.param, LIMITS.param);
    if (hi <= lo) { lo = -3; hi = 3; }
    ranges[p] = [lo, hi];
  }

  const spec = {
    v: 1,
    kind,
    fx,
    fy,
    params,
    ranges,
    seed: isValidSeed(raw.seed) ? raw.seed : 1,
    palette: PALETTE_IDS.includes(raw.palette) ? raw.palette : 'garden',
    shift: num(raw.shift, 0, -1, 1),
    view: sanitizeView(raw.view),
  };

  if (kind === 'curve') {
    spec.t0 = num(raw.t0, 0, -LIMITS.curve.t, LIMITS.curve.t);
    spec.t1 = num(raw.t1, Math.PI * 2, -LIMITS.curve.t, LIMITS.curve.t);
    if (spec.t1 === spec.t0) spec.t1 = spec.t0 + 1;
    spec.samples = Math.round(num(raw.samples, 3000, ...LIMITS.curve.samples));
    spec.width = num(raw.width, 2, 0.25, 12);
  } else if (kind === 'attractor') {
    spec.points = Math.round(num(raw.points, 600000, ...LIMITS.attractor.points));
  } else {
    spec.iter = Math.round(num(raw.iter, 120, ...LIMITS.fractal.iter));
    spec.bailout = num(raw.bailout, 4, ...LIMITS.fractal.bailout);
    spec.init = raw.init === 'pixel' ? 'pixel' : 'zero';
    if (!spec.view) spec.view = { cx: -0.5, cy: 0, scale: 1.4 };
  }
  return spec;
}

function sanitizeView(v) {
  if (!v || typeof v !== 'object') return null;
  const cx = num(v.cx, NaN, -LIMITS.view.center, LIMITS.view.center);
  const cy = num(v.cy, NaN, -LIMITS.view.center, LIMITS.view.center);
  const scale = num(v.scale, NaN, ...LIMITS.view.scale);
  if (![cx, cy, scale].every(Number.isFinite)) return null;
  return { cx, cy, scale };
}

/** Is this formula valid for this kind? Returns null or a FormulaError. */
export function checkFormula(kind, src) {
  try {
    parse(src, { vars: KINDS[kind].vars });
    return null;
  } catch (e) {
    if (e instanceof FormulaError) return e;
    throw e;
  }
}

/** Grow new parameters from a seed, inside each parameter's slider range. */
export function paramsFromSeed(spec, seed) {
  const rand = mulberry32(seed);
  const params = {};
  for (const p of PARAMS) {
    const [lo, hi] = spec.ranges[p];
    params[p] = Math.round((lo + rand() * (hi - lo)) * 1000) / 1000;
  }
  return params;
}

export function cloneSpec(spec) {
  return JSON.parse(JSON.stringify(spec));
}

export function newSeed() {
  return randomSeed();
}

// ----------------------------------------------------------- share links

export function encodeSpec(spec) {
  const json = JSON.stringify(spec);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeSpec(text) {
  if (typeof text !== 'string' || text.length > 20000) throw new Error('Link is too long.');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return sanitizeSpec(JSON.parse(new TextDecoder().decode(bytes)));
}
