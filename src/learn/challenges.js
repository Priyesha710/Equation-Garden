// Self-paced challenges. Each one teaches a single idea: read the lesson, change the
// starter formulas or sliders until your drawing matches the faint target.

import { sanitizeSpec } from '../art/spec.js';

const C = (spec) => sanitizeSpec({ seed: 7, palette: 'garden', ...spec });

const raw = [
  {
    id: 'circle-waves',
    level: 'Seedling',
    title: 'A circle is two waves',
    concept: 'Parametric equations',
    lesson: [
      'A parametric curve gives x and y as separate functions of one number, t. As t runs from 0 to 2π, the point (x(t), y(t)) moves and leaves a trail.',
      'Right now both coordinates are cos(t), so x always equals y and the point slides back and forth along a diagonal line.',
      'Cosine and sine are the same wave, a quarter turn apart. Use one for x and the other for y.',
    ],
    goal: 'Turn the diagonal line into the unit circle.',
    hints: ['Only y(t) needs to change.', 'Try y(t) = sin(t).'],
    starter: { kind: 'curve', fx: 'cos(t)', fy: 'cos(t)', t0: 0, t1: 6.2832, samples: 2000, width: 3, view: { cx: 0, cy: 0, scale: 1.4 } },
    target: { kind: 'curve', fx: 'cos(t)', fy: 'sin(t)', t0: 0, t1: 6.2832, samples: 2000, width: 3 },
  },
  {
    id: 'ellipse-stretch',
    level: 'Seedling',
    title: 'Stretch it into an ellipse',
    concept: 'Scaling',
    lesson: [
      'Multiplying a coordinate by a number stretches the drawing along that axis. Here x(t) = a·cos(t), so the slider a sets the width.',
      'The target is twice as wide as it is tall.',
    ],
    goal: 'Use the a slider to match the ellipse.',
    hints: ['The circle is 1 unit tall. How wide is the target?', 'Set a to 2.'],
    starter: { kind: 'curve', fx: 'a*cos(t)', fy: 'sin(t)', params: { a: 1, b: 0, c: 0, d: 0 }, ranges: { a: [0, 4], b: [-3, 3], c: [-3, 3], d: [-3, 3] }, t0: 0, t1: 6.2832, samples: 2000, width: 3, view: { cx: 0, cy: 0, scale: 1.6 } },
    target: { kind: 'curve', fx: '2*cos(t)', fy: 'sin(t)', t0: 0, t1: 6.2832, samples: 2000, width: 3 },
  },
  {
    id: 'lissajous-ratio',
    level: 'Sprout',
    title: 'Frequency ratios',
    concept: 'Lissajous figures',
    lesson: [
      'When x and y oscillate at different frequencies a and b, the trail weaves a Lissajous figure. Oscilloscopes draw these to compare two signals.',
      'Here y(t) = sin(a·t + π/6) and x(t) = sin(b·t). Count the places where the figure touches its top edge: that is a. Count where it touches its right edge: that is b.',
    ],
    goal: 'Find the frequencies a and b that make the target.',
    hints: ['The target touches the top edge 3 times.', 'Try a = 3 and b = 2.'],
    starter: { kind: 'curve', fx: 'sin(b*t)', fy: 'sin(a*t + pi/6)', params: { a: 1, b: 1, c: 0, d: 0 }, ranges: { a: [1, 6], b: [1, 6], c: [-3, 3], d: [-3, 3] }, t0: 0, t1: 6.2832, samples: 3000, width: 2.5, view: { cx: 0, cy: 0, scale: 1.3 } },
    target: { kind: 'curve', fx: 'sin(2*t)', fy: 'sin(3*t + pi/6)', t0: 0, t1: 6.2832, samples: 3000 },
  },
  {
    id: 'spiral-growth',
    level: 'Sprout',
    title: 'Grow a spiral',
    concept: 'Polar coordinates',
    lesson: [
      'In polar form, a point is a distance r from the center at an angle t. Its position is x = r·cos(t), y = r·sin(t).',
      'If r stays at 1 you get a circle. If r grows with t, each turn lands further out: a spiral.',
      'Running t from 0 to 6π makes three full turns.',
    ],
    goal: 'Make r grow as 0.2·t so the circle opens into a spiral.',
    hints: ['Replace the r in both formulas, which is 1 now.', 'x(t) = 0.2*t*cos(t) and y(t) = 0.2*t*sin(t).'],
    starter: { kind: 'curve', fx: '1*cos(t)', fy: '1*sin(t)', t0: 0, t1: 18.85, samples: 3000, width: 2.5, view: { cx: 0, cy: 0, scale: 4.2 } },
    target: { kind: 'curve', fx: '0.2*t*cos(t)', fy: '0.2*t*sin(t)', t0: 0, t1: 18.85, samples: 3000 },
  },
  {
    id: 'rose-petals',
    level: 'Bloom',
    title: 'Count the petals',
    concept: 'Rose curves',
    lesson: [
      'A rose curve sets r = cos(k·t). The petals come from r swinging between positive and negative.',
      'When k is odd, the rose has k petals. When k is even, it has 2k, because the negative half draws new petals instead of retracing old ones.',
    ],
    goal: 'The target has 8 petals. Pick k (the a slider) to match.',
    hints: ['8 is even, so k = 8 ÷ 2.', 'Set a to 4.'],
    starter: { kind: 'curve', fx: 'cos(a*t)*cos(t)', fy: 'cos(a*t)*sin(t)', params: { a: 3, b: 0, c: 0, d: 0 }, ranges: { a: [1, 9], b: [-3, 3], c: [-3, 3], d: [-3, 3] }, t0: 0, t1: 6.2832, samples: 3000, width: 2.5, view: { cx: 0, cy: 0, scale: 1.2 } },
    target: { kind: 'curve', fx: 'cos(4*t)*cos(t)', fy: 'cos(4*t)*sin(t)', t0: 0, t1: 6.2832, samples: 3000 },
  },
  {
    id: 'decay',
    level: 'Bloom',
    title: 'Let it wind down',
    concept: 'Exponential decay',
    lesson: [
      'A real pendulum loses energy, so its swing shrinks. Multiplying a wave by e^(−c·t) makes it shrink by the same fraction every second.',
      'The starter swings forever. The target is a harmonograph that spirals inward.',
    ],
    goal: 'Multiply both coordinates by exp(-0.05*t).',
    hints: ['Wrap each formula: exp(-0.05*t)*( ... ).', 'x(t) = exp(-0.05*t)*sin(3*t), y(t) = exp(-0.05*t)*sin(2*t + 1).'],
    starter: { kind: 'curve', fx: 'sin(3*t)', fy: 'sin(2*t + 1)', t0: 0, t1: 60, samples: 6000, width: 1.5, view: { cx: 0, cy: 0, scale: 1.2 } },
    target: { kind: 'curve', fx: 'exp(-0.05*t)*sin(3*t)', fy: 'exp(-0.05*t)*sin(2*t + 1)', t0: 0, t1: 60, samples: 6000 },
  },
  {
    id: 'mandelbrot-square',
    level: 'Tree',
    title: 'Square a complex number',
    concept: 'Complex numbers and the Mandelbrot set',
    lesson: [
      'A complex number z = x + iy squares to (x² − y²) + i(2xy). The Mandelbrot set repeats z → z² + c for each pixel c = (u, v) and keeps the pixels whose z never escapes.',
      'The starter forgot something when it squared z: the imaginary part 2xy lost its 2.',
    ],
    goal: 'Fix y′ so the iteration really is z² + c.',
    hints: ['Look at y′ = x*y + v.', 'It should be y′ = 2*x*y + v.'],
    starter: { kind: 'fractal', fx: 'x^2 - y^2 + u', fy: 'x*y + v', iter: 80, bailout: 4, init: 'zero', view: { cx: -0.6, cy: 0, scale: 1.25 } },
    target: { kind: 'fractal', fx: 'x^2 - y^2 + u', fy: '2*x*y + v', iter: 80, bailout: 4, init: 'zero', view: { cx: -0.6, cy: 0, scale: 1.25 } },
  },
  {
    id: 'julia-constant',
    level: 'Tree',
    title: 'Find the Julia set',
    concept: 'Julia sets',
    lesson: [
      'A Julia set uses the same rule z → z² + c, but c = (a, b) is the same for every pixel, and each pixel is where z starts.',
      'Every point c in the Mandelbrot set gives a connected Julia set. Points outside it give scattered dust.',
      'The target uses c = (−0.4, 0.6), a point near the edge of the Mandelbrot set.',
    ],
    goal: 'Set a and b so your Julia set matches the target.',
    hints: ['a is the real part of c, and b is the imaginary part.', 'Set a = -0.4 and b = 0.6.'],
    starter: { kind: 'fractal', fx: 'x^2 - y^2 + a', fy: '2*x*y + b', params: { a: 0, b: 0, c: 0, d: 0 }, ranges: { a: [-1.5, 1.5], b: [-1.5, 1.5], c: [-3, 3], d: [-3, 3] }, iter: 120, bailout: 4, init: 'pixel', view: { cx: 0, cy: 0, scale: 1.3 } },
    target: { kind: 'fractal', fx: 'x^2 - y^2 + a', fy: '2*x*y + b', params: { a: -0.4, b: 0.6, c: 0, d: 0 }, iter: 120, bailout: 4, init: 'pixel', view: { cx: 0, cy: 0, scale: 1.3 } },
  },
  {
    id: 'clifford-complete',
    level: 'Forest',
    title: 'Complete the attractor',
    concept: 'Iterated maps and chaos',
    lesson: [
      'An attractor comes from applying one rule over and over: (x, y) → (x′, y′). After a few steps the points settle onto a shape, the attractor, and never leave it.',
      'The Clifford map is x′ = sin(a·y) + c·cos(a·x) and y′ = sin(b·x) + d·cos(b·y). The starter left out the c·cos(a·x) term.',
    ],
    goal: 'Add the missing term to x′ to grow the full Clifford attractor.',
    hints: ['x′ has two terms, and only one is there.', 'x′ = sin(a*y) + c*cos(a*x).'],
    starter: { kind: 'attractor', fx: 'sin(a*y)', fy: 'sin(b*x) + d*cos(b*y)', params: { a: -1.4, b: 1.6, c: 1.0, d: 0.7 }, points: 400000, palette: 'aurora' },
    target: { kind: 'attractor', fx: 'sin(a*y) + c*cos(a*x)', fy: 'sin(b*x) + d*cos(b*y)', params: { a: -1.4, b: 1.6, c: 1.0, d: 0.7 }, points: 400000 },
  },
];

export const CHALLENGES = raw.map((c) => ({
  ...c,
  starter: C(c.starter),
  target: C({ ...c.starter, ...c.target, params: c.target.params || c.starter.params, ranges: c.starter.ranges }),
}));

export function challengeById(id) {
  return CHALLENGES.find((c) => c.id === id) || null;
}
