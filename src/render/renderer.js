// WebGL renderer for the three kinds of artwork.
//  - fractal:   a fragment shader generated from the formula AST runs per pixel on the GPU
//  - attractor: the orbit is iterated on the CPU into a density map, uploaded as a texture
//  - curve:     sampled points become a triangle mesh with per-vertex palette colors

import { parse, compileGLSL, GLSL_HELPERS } from '../math/parser.js';
import { KINDS } from '../art/spec.js';
import { paletteColor, paletteBackground, paletteUniforms, isLightPalette } from '../art/palette.js';
import {
  curvePoints, attractorBounds, attractorHistogram, fitView, unionBounds, viewTransform,
} from '../art/compute.js';

export const MAX_FRACTAL_ITER = 1000;

const QUAD_VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const TEX_FS = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
void main() { gl_FragColor = texture2D(uTex, vec2(vUv.x, 1.0 - vUv.y)); }`;

const LINE_VS = `
attribute vec2 aPos;
attribute vec4 aColor;
uniform vec2 uRes;
varying vec4 vColor;
void main() {
  vColor = aColor;
  vec2 clip = aPos / uRes * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const LINE_FS = `
precision mediump float;
varying vec4 vColor;
void main() { gl_FragColor = vColor; }`;

function fractalFS(fx, fy, init) {
  return `
precision highp float;
uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uScale;
uniform vec4 uP;
uniform float uIter;
uniform float uBail;
uniform vec3 uPa; uniform vec3 uPb; uniform vec3 uPc; uniform vec3 uPd;
uniform vec3 uInside;
uniform float uShift;
${GLSL_HELPERS}
float fractalTone(float s) { return log2(1.0 + s) * 0.22; }
vec3 eg_palette(float t) { return clamp(uPa + uPb * cos(6.2831853 * (uPc * t + uPd + uShift)), 0.0, 1.0); }
void main() {
  float u = uCenter.x + (gl_FragCoord.x - 0.5 * uRes.x) / (0.5 * uRes.y) * uScale;
  float v = uCenter.y + (gl_FragCoord.y - 0.5 * uRes.y) / (0.5 * uRes.y) * uScale;
  float a = uP.x; float b = uP.y; float c = uP.z; float d = uP.w;
  float x = ${init === 'pixel' ? 'u' : '0.0'};
  float y = ${init === 'pixel' ? 'v' : '0.0'};
  float n = 0.0;
  float r2 = 0.0;
  bool escaped = false;
  for (int i = 0; i < ${MAX_FRACTAL_ITER}; i++) {
    if (float(i) >= uIter) break;
    float nx = ${fx};
    float ny = ${fy};
    x = nx; y = ny;
    r2 = x * x + y * y;
    if (!(r2 <= uBail * uBail)) { escaped = true; break; }
    n += 1.0;
  }
  if (!escaped) { gl_FragColor = vec4(uInside, 1.0); return; }
  float ll = log2(max(1.0001, 0.5 * log2(max(r2, 1.0001))));
  float s = max(0.0, n + 1.0 - min(ll, 4.0));
  gl_FragColor = vec4(eg_palette(fractalTone(s)), 1.0);
}`;
}

/** The same tone mapping as the shader, for CPU exports. */
export function fractalTone(s) {
  return Math.log2(1 + s) * 0.22;
}

export function fractalInside(paletteId) {
  if (isLightPalette(paletteId)) return [0.12, 0.11, 0.1];
  return paletteBackground(paletteId).map((c) => c * 0.6);
}

/** Line width in device pixels for a canvas of height h (width is set at 700px tall). */
export function lineWidthPx(spec, h) {
  return Math.max(0.5, spec.width * (h / 700));
}

export class Renderer {
  constructor(canvas, { preserveDrawingBuffer = false } = {}) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer, antialias: true, premultipliedAlpha: false, alpha: true });
    if (!gl) throw new Error('WebGL is not available in this browser.');
    this.gl = gl;
    this.programs = new Map();
    this.lost = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.programs.clear(); this.#initBuffers(); });
    this.#initBuffers();
  }

  #initBuffers() {
    const gl = this.gl;
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.lineBuf = gl.createBuffer();
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  maxSize() {
    const gl = this.gl;
    return Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0], 8192);
  }

  #program(key, vs, fs) {
    let p = this.programs.get(key);
    if (p) return p;
    const gl = this.gl;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        gl.deleteShader(s);
        throw new Error(`The GPU could not compile this formula. ${log || ''}`.trim());
      }
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('The GPU could not link this formula.');
    const uniforms = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i);
      uniforms[info.name] = gl.getUniformLocation(prog, info.name);
    }
    p = { prog, uniforms, attribs: {} };
    for (const name of ['aPos', 'aColor']) p.attribs[name] = gl.getAttribLocation(prog, name);
    if (this.programs.size > 24) this.programs.clear();
    this.programs.set(key, p);
    return p;
  }

  #clear(spec, transparent) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const bg = paletteBackground(spec.palette);
    gl.clearColor(bg[0], bg[1], bg[2], transparent ? 0 : 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /**
   * Draw a spec. Options:
   *   view        explicit {cx, cy, scale}; when absent, curves and attractors fit themselves
   *   quality     1 for full, lower for fast previews while dragging
   *   ghost       a second curve spec to draw faintly behind (learning mode)
   *   axes        draw x/y axes with unit ticks
   *   transparent clear to transparent (PNG export of curves and attractors)
   * Returns { view, warning }.
   */
  render(spec, { view = spec.view, quality = 1, ghost = null, axes = false, transparent = false } = {}) {
    if (this.lost) return { view, warning: 'The graphics context was lost. Reload the page to continue.' };
    const w = this.canvas.width, h = this.canvas.height;
    const aspect = w / h;
    if (spec.kind === 'fractal') {
      const v = view || spec.view;
      this.#drawFractal(spec, v);
      if (axes) this.#drawAxes(v, spec.palette);
      return { view: v };
    }
    if (spec.kind === 'attractor') {
      let v = view;
      if (!v) {
        const b = attractorBounds(spec);
        if (!b) {
          this.#clear(spec, transparent);
          return { view: { cx: 0, cy: 0, scale: 1.5 }, warning: 'This map escapes to infinity. Try smaller parameters.' };
        }
        v = fitView(b, aspect, 0.02);
      }
      const warning = this.#drawAttractor(spec, v, quality, transparent);
      if (axes) this.#drawAxes(v, spec.palette);
      return { view: v, warning };
    }
    // curve
    const pts = curvePoints(spec, Math.max(200, Math.round(spec.samples * Math.min(1, quality * 2))));
    let ghostPts = null;
    if (ghost) ghostPts = curvePoints(ghost, Math.min(ghost.samples, 6000));
    let v = view;
    if (!v) v = fitView(unionBounds(pts.bounds, ghostPts?.bounds), aspect);
    this.#clear(spec, transparent);
    if (axes) this.#drawAxes(v, spec.palette);
    if (ghostPts) {
      const light = isLightPalette(spec.palette);
      this.#drawPolyline(ghostPts, v, lineWidthPx(spec, h) * 3 + 4, () => (light ? [0, 0, 0, 0.12] : [1, 1, 1, 0.16]));
    }
    const n = pts.xs.length;
    const width = lineWidthPx(spec, h);
    this.#drawPolyline(pts, v, width, (i) => [...paletteColor(spec.palette, i / n, spec.shift), 0.95]);
    const finite = pts.xs.some((x) => x === x);
    return { view: v, warning: finite ? null : 'This curve has no points you can draw. Check the formulas and the t range.' };
  }

  #drawFractal(spec, view) {
    const gl = this.gl;
    const vars = KINDS.fractal.vars;
    const names = Object.fromEntries(vars.map((n) => [n, n]));
    const fx = compileGLSL(parse(spec.fx, { vars }), names);
    const fy = compileGLSL(parse(spec.fy, { vars }), names);
    const p = this.#program(`fractal|${spec.init}|${fx}|${fy}`, QUAD_VS, fractalFS(fx, fy, spec.init));
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(p.prog);
    const u = p.uniforms;
    const pal = paletteUniforms(spec.palette);
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uCenter, view.cx, view.cy);
    gl.uniform1f(u.uScale, view.scale);
    gl.uniform4f(u.uP, spec.params.a, spec.params.b, spec.params.c, spec.params.d);
    gl.uniform1f(u.uIter, Math.min(spec.iter, MAX_FRACTAL_ITER));
    gl.uniform1f(u.uBail, spec.bailout);
    gl.uniform3fv(u.uPa, pal.a); gl.uniform3fv(u.uPb, pal.b); gl.uniform3fv(u.uPc, pal.c); gl.uniform3fv(u.uPd, pal.d);
    gl.uniform3fv(u.uInside, fractalInside(spec.palette));
    gl.uniform1f(u.uShift, spec.shift);
    this.#drawQuad(p);
  }

  #drawAttractor(spec, view, quality, transparent) {
    const gl = this.gl;
    const scale = quality < 1 ? 0.5 : 1;
    const w = Math.max(1, Math.round(this.canvas.width * scale));
    const h = Math.max(1, Math.round(this.canvas.height * scale));
    const areaFactor = (this.canvas.width * this.canvas.height) / (900 * 600);
    const points = Math.round(Math.min(6e6, spec.points * Math.max(1, areaFactor)) * quality);
    const { hist, max, escaped } = attractorHistogram(spec, w, h, view, Math.max(10000, points));
    const rgba = toneMapDensity(hist, max, spec, transparent);
    this.#clear(spec, transparent);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    const p = this.#program('texture', QUAD_VS, TEX_FS);
    gl.useProgram(p.prog);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1i(p.uniforms.uTex, 0);
    this.#drawQuad(p);
    if (escaped) return 'This map keeps escaping to infinity, so only part of it is drawn.';
    if (max === 0) return 'No points landed in view. Press Fit to find the attractor.';
    return null;
  }

  #drawQuad(p) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(p.attribs.aPos);
    gl.vertexAttribPointer(p.attribs.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Thick polyline as triangles. color(i) gives [r, g, b, a] for sample i. */
  #drawPolyline({ xs, ys }, view, width, color) {
    const gl = this.gl;
    const w = this.canvas.width, h = this.canvas.height;
    const { x0, y0, sx, sy } = viewTransform(view, w, h);
    const half = width / 2;
    const jump = Math.max(w, h) * 0.6; // skip segments that leap across the canvas (tan, 1/x)
    const verts = [];
    for (let i = 0; i + 1 < xs.length; i++) {
      const ax = (xs[i] - x0) * sx, ay = (y0 - ys[i]) * sy;
      const bx = (xs[i + 1] - x0) * sx, by = (y0 - ys[i + 1]) * sy;
      if (!(ax === ax && bx === bx)) continue;
      let dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len === 0 || len > jump) continue;
      if (Math.max(Math.abs(ax), Math.abs(bx), Math.abs(ay), Math.abs(by)) > 1e6) continue;
      dx /= len; dy /= len;
      const nx = -dy * half, ny = dx * half;
      // extend by half a width at each end so joins look continuous
      const ex = dx * half * 0.5, ey = dy * half * 0.5;
      const c = color(i);
      const p1 = [ax - ex + nx, ay - ey + ny], p2 = [ax - ex - nx, ay - ey - ny];
      const p3 = [bx + ex + nx, by + ey + ny], p4 = [bx + ex - nx, by + ey - ny];
      for (const p of [p1, p2, p3, p3, p2, p4]) verts.push(p[0], p[1], c[0], c[1], c[2], c[3]);
    }
    if (!verts.length) return;
    const p = this.#program('line', LINE_VS, LINE_FS);
    gl.useProgram(p.prog);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(p.uniforms.uRes, w, h);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(p.attribs.aPos);
    gl.vertexAttribPointer(p.attribs.aPos, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(p.attribs.aColor);
    gl.vertexAttribPointer(p.attribs.aColor, 4, gl.FLOAT, false, 24, 8);
    gl.drawArrays(gl.TRIANGLES, 0, verts.length / 6);
    gl.disableVertexAttribArray(p.attribs.aColor);
  }

  #drawAxes(view, paletteId) {
    const w = this.canvas.width, h = this.canvas.height;
    const halfW = view.scale * (w / h);
    const light = isLightPalette(paletteId);
    const col = light ? [0, 0, 0, 0.35] : [1, 1, 1, 0.3];
    const tickCol = light ? [0, 0, 0, 0.25] : [1, 1, 1, 0.22];
    const line = (x1, y1, x2, y2, c, width) =>
      this.#drawPolyline({ xs: [x1, x2], ys: [y1, y2] }, view, width, () => c);
    const lw = Math.max(1, h / 700);
    line(view.cx - halfW, 0, view.cx + halfW, 0, col, lw);
    line(0, view.cy - view.scale, 0, view.cy + view.scale, col, lw);
    // unit ticks, thinned out when zoomed far out
    const span = view.scale * 2;
    const step = Math.pow(10, Math.floor(Math.log10(span / 2)));
    const tick = view.scale * 0.015;
    for (let k = Math.ceil((view.cx - halfW) / step); k * step <= view.cx + halfW && k < 1e4; k++) {
      if (k !== 0) line(k * step, -tick, k * step, tick, tickCol, lw);
    }
    for (let k = Math.ceil((view.cy - view.scale) / step); k * step <= view.cy + view.scale && k < 1e4; k++) {
      if (k !== 0) line(-tick, k * step, tick, k * step, tickCol, lw);
    }
  }

  destroy() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Log-scale a density histogram into RGBA bytes with the spec's palette. */
export function toneMapDensity(hist, max, spec, transparent) {
  const rgba = new Uint8ClampedArray(hist.length * 4);
  if (max === 0) return rgba;
  const bg = paletteBackground(spec.palette);
  const lmax = Math.log1p(max);
  // a small lookup table keeps this fast for millions of pixels
  const LUT = 256;
  const lut = new Array(LUT);
  for (let i = 0; i < LUT; i++) lut[i] = paletteColor(spec.palette, 0.15 + (i / (LUT - 1)) * 0.85, spec.shift);
  for (let i = 0; i < hist.length; i++) {
    const c = hist[i];
    if (c === 0) continue;
    const v = Math.log1p(c) / lmax;
    const k = Math.min(1, Math.pow(v, 0.75) * 1.15);
    const col = lut[Math.min(LUT - 1, (v * (LUT - 1)) | 0)];
    const o = i * 4;
    if (transparent) {
      rgba[o] = col[0] * 255; rgba[o + 1] = col[1] * 255; rgba[o + 2] = col[2] * 255; rgba[o + 3] = k * 255;
    } else {
      rgba[o] = (bg[0] * (1 - k) + col[0] * k) * 255;
      rgba[o + 1] = (bg[1] * (1 - k) + col[1] * k) * 255;
      rgba[o + 2] = (bg[2] * (1 - k) + col[2] * k) * 255;
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}
