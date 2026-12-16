// How close is the learner's drawing to the target? Scores run 0–100; 90 passes.
// Scoring compares the math, not pixels, so zoom, palette and line width don't matter.

import { curvePoints, attractorBounds, attractorHistogram, fractalGrid, fitView } from '../art/compute.js';

export const PASS_SCORE = 90;

export function scoreAttempt(user, target) {
  if (user.kind !== target.kind) return { score: 0, detail: `This challenge needs a ${target.kind}.` };
  try {
    if (target.kind === 'curve') return scoreCurve(user, target);
    if (target.kind === 'attractor') return scoreAttractor(user, target);
    return scoreFractal(user, target);
  } catch {
    return { score: 0, detail: 'Fix the formula to see your score.' };
  }
}

// Curves: symmetric mean nearest-neighbour distance between the two point sets,
// relative to the size of the target. Different parametrizations of the same shape
// (cos t vs sin(t + π/2)) score the same.
function scoreCurve(user, target) {
  const N = 900;
  const a = finitePoints(curvePoints(user, N));
  const b = finitePoints(curvePoints(target, N));
  if (!a.length) return { score: 0, detail: 'Your curve has no drawable points yet.' };
  const tb = curvePoints(target, N).bounds;
  const diag = Math.hypot(tb.maxX - tb.minX, tb.maxY - tb.minY) || 1;
  const d = (meanNearest(a, b) + meanNearest(b, a)) / 2 / diag;
  const score = 100 * Math.exp(-d / 0.02);
  const missing = meanNearest(b, a) / diag; // parts of the target you haven't covered
  const extra = meanNearest(a, b) / diag; // parts you drew that the target doesn't have
  let detail = null;
  if (score < PASS_SCORE) {
    if (missing > extra * 1.8) detail = 'Your curve covers only part of the target.';
    else if (extra > missing * 1.8) detail = 'Your curve goes places the target doesn\'t.';
    else detail = 'The overall shape is off. Compare the two outlines.';
  }
  return { score: round(score), detail };
}

function finitePoints({ xs, ys }) {
  const out = [];
  for (let i = 0; i < xs.length; i++) if (xs[i] === xs[i]) out.push([xs[i], ys[i]]);
  return out;
}

function meanNearest(from, to) {
  if (!to.length) return Infinity;
  // sort `to` by x and scan outward: much faster than all pairs for curves
  const sorted = [...to].sort((p, q) => p[0] - q[0]);
  const xs = sorted.map((p) => p[0]);
  let total = 0;
  for (const [x, y] of from) {
    let lo = 0, hi = xs.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (xs[mid] < x) lo = mid + 1; else hi = mid; }
    let best = Infinity;
    for (let i = lo; i < sorted.length && (sorted[i][0] - x) ** 2 < best; i++) {
      const dd = (sorted[i][0] - x) ** 2 + (sorted[i][1] - y) ** 2;
      if (dd < best) best = dd;
    }
    for (let i = lo - 1; i >= 0 && (x - sorted[i][0]) ** 2 < best; i--) {
      const dd = (sorted[i][0] - x) ** 2 + (sorted[i][1] - y) ** 2;
      if (dd < best) best = dd;
    }
    total += Math.sqrt(best);
  }
  return total / from.length;
}

// Fractals: compare which points stay bounded (the set itself) and how fast the
// others escape, on a grid over the target's view.
function scoreFractal(user, target) {
  const G = 72;
  const view = target.view;
  const a = fractalGrid({ ...user, view }, G, G, view, target.iter, target.bailout);
  const b = fractalGrid(target, G, G, view, target.iter, target.bailout);
  let inter = 0, union = 0, outside = 0, close = 0;
  for (let i = 0; i < a.length; i++) {
    const ia = a[i] < 0, ib = b[i] < 0;
    if (ia || ib) union++;
    if (ia && ib) inter++;
    if (!ia && !ib) { outside++; if (Math.abs(a[i] - b[i]) <= 1.5) close++; }
  }
  const iou = union ? inter / union : 1;
  const esc = outside ? close / outside : 1;
  const score = 100 * (0.7 * iou + 0.3 * esc);
  let detail = null;
  if (score < PASS_SCORE) {
    detail = iou < 0.8 ? 'The shape of the set (the dark region) doesn\'t match yet.' : 'The set matches. The colors outside it still differ.';
  }
  return { score: round(score), detail };
}

// Attractors: compare density maps over the target's bounds.
function scoreAttractor(user, target) {
  const G = 48;
  const bounds = attractorBounds(target);
  if (!bounds) return { score: 0, detail: 'The target could not be drawn.' };
  const view = fitView(bounds, 1, 0.1);
  const P = 120000;
  const a = attractorHistogram({ ...user, points: P }, G, G, view, P);
  const b = attractorHistogram({ ...target, points: P }, G, G, view, P);
  if (a.escaped || !a.max) return { score: 0, detail: 'Your map escapes to infinity or leaves the frame.' };
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.hist.length; i++) {
    const x = Math.sqrt(a.hist[i]), y = Math.sqrt(b.hist[i]);
    dot += x * y; na += x * x; nb += y * y;
  }
  const cos = na && nb ? dot / Math.sqrt(na * nb) : 0;
  const score = 100 * Math.pow(Math.max(0, cos), 4);
  return { score: round(score), detail: score < PASS_SCORE ? 'The cloud of points has a different shape.' : null };
}

const round = (s) => Math.max(0, Math.min(100, Math.round(s * 10) / 10));
