// Maker mode: clean SVG and high-resolution PNG.
//  - curves become real vector paths, split into color runs along t
//  - attractors and fractals become quantized color layers: each layer is one <path>
//    made of run-length-merged cells, so the file stays small and edits cleanly in
//    Illustrator, Inkscape or Figma.

import { Renderer, fractalTone, fractalInside, lineWidthPx, MAX_FRACTAL_ITER } from '../render/renderer.js';
import { paletteColor, paletteBackground, toHex } from '../art/palette.js';
import {
  curvePoints, attractorBounds, attractorHistogram, fractalGrid, fitView, viewTransform,
} from '../art/compute.js';

const fmt = (n) => {
  const s = n.toFixed(2);
  return s.replace(/\.?0+$/, '') || '0';
};

export function escapeXML(s) {
  return String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

/** Resolve the view used for export: the screen's view, or a fresh fit. */
export function exportView(spec, view, width, height) {
  if (view) return view;
  if (spec.kind === 'fractal') return spec.view;
  if (spec.kind === 'attractor') return fitView(attractorBounds(spec), width / height, 0.02);
  return fitView(curvePoints(spec, Math.min(spec.samples, 6000)).bounds, width / height);
}

export function exportSVG(spec, { width = 1600, height = 1000, view = null, background = true, title = 'Equation Garden' } = {}) {
  const v = exportView(spec, view, width, height);
  let body = '';
  if (spec.kind === 'curve') body = svgCurve(spec, v, width, height);
  else if (spec.kind === 'attractor') body = svgAttractor(spec, v, width, height, background);
  else body = svgFractal(spec, v, width, height);
  const bg = background || spec.kind === 'fractal'
    ? `<rect width="${width}" height="${height}" fill="${toHex(paletteBackground(spec.palette))}"/>\n` : '';
  const desc = `Grown in Equation Garden. kind=${spec.kind}; ${spec.kind === 'curve' ? 'x(t)' : "x'"} = ${spec.fx}; ${spec.kind === 'curve' ? 'y(t)' : "y'"} = ${spec.fy}; ` +
    `a=${spec.params.a}, b=${spec.params.b}, c=${spec.params.c}, d=${spec.params.d}; seed=${spec.seed}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<title>${escapeXML(title)}</title>
<desc>${escapeXML(desc)}</desc>
${bg}${body}</svg>
`;
}

function svgCurve(spec, view, width, height) {
  const { xs, ys } = curvePoints(spec);
  const { x0, y0, sx, sy } = viewTransform(view, width, height);
  const jump = Math.max(width, height) * 0.6;
  const RUNS = 48;
  const n = xs.length;
  const stroke = fmt(lineWidthPx(spec, height));
  const out = [];
  for (let r = 0; r < RUNS; r++) {
    const start = Math.floor((r * (n - 1)) / RUNS);
    const end = Math.floor(((r + 1) * (n - 1)) / RUNS);
    let d = '';
    let pen = false;
    let px = 0, py = 0;
    for (let i = start; i <= end; i++) {
      const x = (xs[i] - x0) * sx, y = (y0 - ys[i]) * sy;
      if (!(x === x) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) { pen = false; continue; }
      if (pen && Math.hypot(x - px, y - py) > jump) pen = false;
      d += `${pen ? 'L' : 'M'}${fmt(x)} ${fmt(y)}`;
      pen = true; px = x; py = y;
    }
    if (!d) continue;
    const color = toHex(paletteColor(spec.palette, (start + end) / 2 / n, spec.shift));
    out.push(`<path d="${d}"/>`.replace('<path', `<path stroke="${color}"`));
  }
  return `<g fill="none" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">\n${out.join('\n')}\n</g>\n`;
}

/** Group grid cells by layer index and emit one run-length-merged path per layer. */
function layeredPaths(gw, gh, cell, layerOf, styleOf) {
  const layers = new Map();
  for (let y = 0; y < gh; y++) {
    let x = 0;
    while (x < gw) {
      const layer = layerOf(y * gw + x);
      if (layer < 0) { x++; continue; }
      let run = 1;
      while (x + run < gw && layerOf(y * gw + x + run) === layer) run++;
      const d = `M${fmt(x * cell)} ${fmt(y * cell)}h${fmt(run * cell)}v${fmt(cell)}h-${fmt(run * cell)}z`;
      if (!layers.has(layer)) layers.set(layer, []);
      layers.get(layer).push(d);
      x += run;
    }
  }
  return [...layers.keys()].sort((a, b) => a - b)
    .map((k) => `<path ${styleOf(k)} d="${layers.get(k).join('')}"/>`).join('\n') + '\n';
}

function svgAttractor(spec, view, width, height, background) {
  const cell = Math.max(1, Math.round(width / 600));
  const gw = Math.ceil(width / cell), gh = Math.ceil(height / cell);
  const { hist, max } = attractorHistogram(spec, gw, gh, view, Math.min(4e6, spec.points * 2));
  if (!max) return '';
  const LEVELS = 12;
  const lmax = Math.log1p(max);
  const bg = paletteBackground(spec.palette);
  const layerOf = (i) => {
    const c = hist[i];
    if (!c) return -1;
    return Math.min(LEVELS - 1, Math.floor((Math.log1p(c) / lmax) * LEVELS));
  };
  const styleOf = (k) => {
    const v = (k + 0.5) / LEVELS;
    const a = Math.min(1, Math.pow(v, 0.75) * 1.15);
    const col = paletteColor(spec.palette, 0.15 + v * 0.85, spec.shift);
    if (background) {
      return `fill="${toHex(col.map((c, i) => bg[i] * (1 - a) + c * a))}"`;
    }
    return `fill="${toHex(col)}" fill-opacity="${fmt(a)}"`;
  };
  return layeredPaths(gw, gh, cell, layerOf, styleOf);
}

function svgFractal(spec, view, width, height) {
  const cell = Math.max(1, Math.round(width / 480));
  const gw = Math.ceil(width / cell), gh = Math.ceil(height / cell);
  // the grid's height in world units must match the full canvas height
  const grid = fractalGrid(spec, gw, gh, { ...view, scale: view.scale * (gh * cell) / height }, Math.min(spec.iter, MAX_FRACTAL_ITER));
  const BANDS = 32;
  const INSIDE = BANDS;
  const layerOf = (i) => {
    const s = grid[i];
    if (s < 0) return INSIDE;
    const t = fractalTone(s);
    return Math.floor((t - Math.floor(t)) * BANDS) % BANDS;
  };
  const inside = toHex(fractalInside(spec.palette));
  const styleOf = (k) => `fill="${k === INSIDE ? inside : toHex(paletteColor(spec.palette, (k + 0.5) / BANDS, spec.shift))}"`;
  return layeredPaths(gw, gh, cell, layerOf, styleOf);
}

/** Render a PNG at any size with an offscreen WebGL canvas. Resolves to a Blob. */
export async function exportPNG(spec, { width = 2400, height = 1500, view = null, transparent = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = new Renderer(canvas, { preserveDrawingBuffer: true });
  try {
    const max = renderer.maxSize();
    if (width > max || height > max) throw new Error(`This device can export up to ${max}×${max} pixels.`);
    const v = exportView(spec, view, width, height);
    renderer.render(spec, { view: v, quality: 1, transparent: transparent && spec.kind !== 'fractal' });
    return await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the PNG.'))), 'image/png'));
  } finally {
    renderer.destroy();
  }
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function safeFilename(title, ext) {
  const base = String(title || 'equation-garden').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return `${base || 'equation-garden'}.${ext}`;
}
