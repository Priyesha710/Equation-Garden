// Starting points for the studio. Each is a spec (see spec.js) plus a short note on
// the math behind it.

import { sanitizeSpec } from './spec.js';

const raw = [
  // ------------------------------------------------------------------ curves
  {
    id: 'lissajous', name: 'Lissajous figure', note: 'Two sine waves at different frequencies, one per axis. The ratio a : b sets the number of lobes.',
    spec: { kind: 'curve', fx: 'sin(a*t + d)', fy: 'sin(b*t)', params: { a: 3, b: 2, c: 0, d: 1.5708 }, ranges: { a: [1, 9], b: [1, 9], c: [-3, 3], d: [0, 6.2832] }, t0: 0, t1: 6.2832, samples: 3000, palette: 'aurora', width: 2 },
  },
  {
    id: 'spiral', name: 'Archimedean spiral', note: 'The radius grows in step with the angle: r = a·t. Each turn adds the same distance.',
    spec: { kind: 'curve', fx: 'a*t*cos(t)', fy: 'a*t*sin(t)', params: { a: 0.1, b: 1, c: 0, d: 0 }, ranges: { a: [0.01, 1], b: [-3, 3], c: [-3, 3], d: [-3, 3] }, t0: 0, t1: 37.699, samples: 4000, palette: 'garden', width: 2 },
  },
  {
    id: 'golden-spiral', name: 'Logarithmic spiral', note: 'r = e^(b·t): every turn scales by the same factor, the shape of nautilus shells.',
    spec: { kind: 'curve', fx: 'exp(b*t)*cos(t)', fy: 'exp(b*t)*sin(t)', params: { a: 1, b: 0.15, c: 0, d: 0 }, ranges: { a: [-3, 3], b: [0.01, 0.4], c: [-3, 3], d: [-3, 3] }, t0: -20, t1: 15, samples: 5000, palette: 'ember', width: 2 },
  },
  {
    id: 'rose', name: 'Rose curve', note: 'r = cos(a·t). An odd whole number a gives a petals; an even one gives 2a.',
    spec: { kind: 'curve', fx: 'cos(a*t)*cos(t)', fy: 'cos(a*t)*sin(t)', params: { a: 5, b: 0, c: 0, d: 0 }, ranges: { a: [1, 12], b: [-3, 3], c: [-3, 3], d: [-3, 3] }, t0: 0, t1: 6.2832, samples: 3000, palette: 'garden', width: 2.5 },
  },
  {
    id: 'harmonograph', name: 'Harmonograph', note: 'Pendulums that slowly lose energy: sine waves multiplied by exp(-c·t).',
    spec: { kind: 'curve', fx: 'exp(-c*t)*(sin(a*t + d) + sin(b*t))', fy: 'exp(-c*t)*(sin(a*t) + sin(b*t + 1.5))', params: { a: 2.01, b: 3, c: 0.02, d: 1.6 }, ranges: { a: [1, 6], b: [1, 6], c: [0, 0.1], d: [0, 6.2832] }, t0: 0, t1: 150, samples: 15000, palette: 'ocean', width: 1 },
  },
  {
    id: 'butterfly', name: 'Butterfly curve', note: "Temple Fay's transcendental curve: exponentials and sines in one polar formula.",
    spec: { kind: 'curve', fx: 'sin(t)*(exp(cos(t)) - 2cos(4t) - sin(t/12)^5)', fy: 'cos(t)*(exp(cos(t)) - 2cos(4t) - sin(t/12)^5)', params: { a: 0, b: 0, c: 0, d: 0 }, t0: 0, t1: 75.398, samples: 12000, palette: 'aurora', width: 1.5 },
  },
  {
    id: 'spirograph', name: 'Spirograph', note: 'An epitrochoid: a pen on a circle of radius b rolling around a circle of radius a.',
    spec: { kind: 'curve', fx: '(a+b)*cos(t) - c*cos((a+b)/b*t)', fy: '(a+b)*sin(t) - c*sin((a+b)/b*t)', params: { a: 5, b: 3, c: 5, d: 0 }, ranges: { a: [1, 10], b: [1, 10], c: [0, 10], d: [-3, 3] }, t0: 0, t1: 18.85, samples: 5000, palette: 'ember', width: 1.5 },
  },
  // -------------------------------------------------------------- attractors
  {
    id: 'clifford', name: 'Clifford attractor', note: 'Clifford Pickover\'s map. Small changes to a–d reshape the whole cloud: that is chaos.',
    spec: { kind: 'attractor', fx: 'sin(a*y) + c*cos(a*x)', fy: 'sin(b*x) + d*cos(b*y)', params: { a: -1.4, b: 1.6, c: 1.0, d: 0.7 }, points: 800000, palette: 'aurora' },
  },
  {
    id: 'dejong', name: 'Peter de Jong attractor', note: 'Four sines and cosines. Each point depends only on the one before.',
    spec: { kind: 'attractor', fx: 'sin(a*y) - cos(b*x)', fy: 'sin(c*x) - cos(d*y)', params: { a: 1.4, b: -2.3, c: 2.4, d: -2.1 }, points: 800000, palette: 'ember' },
  },
  {
    id: 'svensson', name: 'Svensson attractor', note: 'Johnny Svensson\'s variation: a larger d stretches the folds.',
    spec: { kind: 'attractor', fx: 'd*sin(a*x) - sin(b*y)', fy: 'c*cos(a*x) + cos(b*y)', params: { a: 1.4, b: 1.56, c: 1.4, d: -6.56 }, ranges: { a: [-3, 3], b: [-3, 3], c: [-3, 3], d: [-8, 8] }, points: 800000, palette: 'ocean' },
  },
  {
    id: 'bedhead', name: 'Bedhead attractor', note: 'Division makes this map wilder: watch what happens as b nears zero.',
    spec: { kind: 'attractor', fx: 'sin(x*y/b)*y + cos(a*x - y)', fy: 'x + sin(y)/b', params: { a: -0.81, b: -0.92, c: 0, d: 0 }, ranges: { a: [-1, 1], b: [-1, 1], c: [-3, 3], d: [-3, 3] }, points: 800000, palette: 'garden' },
  },
  // ---------------------------------------------------------------- fractals
  {
    id: 'mandelbrot', name: 'Mandelbrot set', note: 'z → z² + c, written with x, y for z and u, v for c. Squaring a complex number doubles its angle.',
    spec: { kind: 'fractal', fx: 'x^2 - y^2 + u', fy: '2*x*y + v', params: { a: 0, b: 0, c: 0, d: 0 }, iter: 150, bailout: 4, init: 'zero', view: { cx: -0.6, cy: 0, scale: 1.25 }, palette: 'garden' },
  },
  {
    id: 'julia', name: 'Julia set', note: 'Same rule, but c = (a, b) is fixed and each pixel is the starting point instead.',
    spec: { kind: 'fractal', fx: 'x^2 - y^2 + a', fy: '2*x*y + b', params: { a: -0.8, b: 0.156, c: 0, d: 0 }, ranges: { a: [-1.5, 1.5], b: [-1.5, 1.5], c: [-3, 3], d: [-3, 3] }, iter: 200, bailout: 4, init: 'pixel', view: { cx: 0, cy: 0, scale: 1.2 }, palette: 'aurora' },
  },
  {
    id: 'burning-ship', name: 'Burning Ship', note: 'Take absolute values before squaring and the set catches fire.',
    spec: { kind: 'fractal', fx: 'x^2 - y^2 + u', fy: '-2*abs(x*y) + v', params: { a: 0, b: 0, c: 0, d: 0 }, iter: 120, bailout: 4, init: 'zero', view: { cx: -0.45, cy: -0.5, scale: 1.2 }, palette: 'ember' },
  },
  {
    id: 'multibrot', name: 'Cubic Multibrot', note: 'z → z³ + c expanded into real and imaginary parts: three-fold symmetry.',
    spec: { kind: 'fractal', fx: 'x^3 - 3*x*y^2 + u', fy: '3*x^2*y - y^3 + v', params: { a: 0, b: 0, c: 0, d: 0 }, iter: 120, bailout: 4, init: 'zero', view: { cx: 0, cy: 0, scale: 1.3 }, palette: 'ocean' },
  },
];

export const PRESETS = raw.map((p) => ({ ...p, spec: sanitizeSpec({ ...p.spec, seed: 20260101 }) }));

export function presetById(id) {
  return PRESETS.find((p) => p.id === id) || PRESETS[0];
}
