import { describe, it, expect } from 'vitest';
import { PRESETS } from '../src/art/presets.js';
import { sanitizeSpec, encodeSpec, decodeSpec, paramsFromSeed } from '../src/art/spec.js';
import { curvePoints, attractorBounds, fractalGrid } from '../src/art/compute.js';
import { CHALLENGES } from '../src/learn/challenges.js';
import { scoreAttempt, PASS_SCORE } from '../src/learn/score.js';
import { cleanArtwork } from '../src/data/store.js';

describe('presets', () => {
  for (const p of PRESETS) {
    it(`${p.id} draws something`, () => {
      if (p.spec.kind === 'curve') {
        const { xs } = curvePoints(p.spec, 500);
        expect([...xs].filter((x) => x === x).length).toBeGreaterThan(400);
      } else if (p.spec.kind === 'attractor') {
        expect(attractorBounds(p.spec)).not.toBeNull();
      } else {
        const g = fractalGrid(p.spec, 24, 16, p.spec.view, 60);
        const inside = [...g].filter((v) => v < 0).length;
        expect(inside).toBeGreaterThan(0);
        expect(inside).toBeLessThan(g.length);
      }
    });
  }
});

describe('specs', () => {
  it('rejects unsafe or broken input', () => {
    expect(() => sanitizeSpec(null)).toThrow();
    expect(() => sanitizeSpec({ kind: 'shader', fx: 'x', fy: 'y' })).toThrow();
    expect(() => sanitizeSpec({ kind: 'curve', fx: 'alert(1)', fy: 't' })).toThrow();
    expect(() => sanitizeSpec({ kind: 'curve', fx: 'x', fy: 't' })).toThrow(); // x isn't a curve variable
  });

  it('clamps numbers into range', () => {
    const s = sanitizeSpec({ kind: 'attractor', fx: 'x', fy: 'y', points: 1e12, params: { a: 1e9, b: 'nope' }, seed: -4 });
    expect(s.points).toBe(3000000);
    expect(s.params.a).toBe(100);
    expect(s.params.b).toBe(0);
    expect(s.seed).toBe(1);
    expect(s.palette).toBe('garden');
  });

  it('round-trips through share links', () => {
    const spec = PRESETS[0].spec;
    expect(decodeSpec(encodeSpec(spec))).toEqual(spec);
  });

  it('grows the same parameters from the same seed', () => {
    const spec = PRESETS.find((p) => p.id === 'clifford').spec;
    expect(paramsFromSeed(spec, 42)).toEqual(paramsFromSeed(spec, 42));
    expect(paramsFromSeed(spec, 42)).not.toEqual(paramsFromSeed(spec, 43));
  });

  it('drops stored rows that fail validation', () => {
    expect(cleanArtwork({ id: 1, title: 'x', spec: { kind: 'curve', fx: 'process', fy: 't' } })).toBeNull();
    const ok = cleanArtwork({ id: 'a', title: 'T', spec: PRESETS[0].spec, thumbnail: 'javascript:alert(1)' });
    expect(ok.thumbnail).toBeNull();
  });
});

describe('challenges', () => {
  for (const c of CHALLENGES) {
    it(`${c.id}: the starter doesn't pass, the target does`, () => {
      expect(scoreAttempt(c.starter, c.target).score).toBeLessThan(PASS_SCORE);
      expect(scoreAttempt(c.target, c.target).score).toBeGreaterThanOrEqual(99);
    });
  }

  // The hints describe an answer in the learner's own starter formulas: check it passes.
  const solutions = {
    'circle-waves': { fy: 'sin(t)' },
    'ellipse-stretch': { params: { a: 2, b: 0, c: 0, d: 0 } },
    'lissajous-ratio': { params: { a: 3, b: 2, c: 0, d: 0 } },
    'spiral-growth': { fx: '0.2*t*cos(t)', fy: '0.2*t*sin(t)' },
    'rose-petals': { params: { a: 4, b: 0, c: 0, d: 0 } },
    decay: { fx: 'exp(-0.05*t)*sin(3*t)', fy: 'exp(-0.05*t)*sin(2*t + 1)' },
    'mandelbrot-square': { fy: '2*x*y + v' },
    'julia-constant': { params: { a: -0.4, b: 0.6, c: 0, d: 0 } },
    'clifford-complete': { fx: 'sin(a*y) + c*cos(a*x)' },
  };
  for (const c of CHALLENGES) {
    it(`${c.id}: the hinted answer passes`, () => {
      const answer = sanitizeSpec({ ...c.starter, ...solutions[c.id] });
      expect(scoreAttempt(answer, c.target).score).toBeGreaterThanOrEqual(PASS_SCORE);
    });
  }

  it('an equivalent formula scores the same as the target', () => {
    const c = CHALLENGES.find((x) => x.id === 'circle-waves');
    const alt = sanitizeSpec({ ...c.starter, fx: 'sin(t + pi/2)', fy: 'cos(t - pi/2)' });
    expect(scoreAttempt(alt, c.target).score).toBeGreaterThanOrEqual(PASS_SCORE);
  });

  it('the Lissajous lesson counts edge touches correctly', () => {
    // "touches the top edge a times and the right edge b times" must hold for the target
    const c = CHALLENGES.find((x) => x.id === 'lissajous-ratio');
    const { xs, ys } = curvePoints(c.target, 20000);
    const touches = (vals, edge) => {
      const pts = [];
      for (let i = 0; i < vals.length; i++) {
        if (Math.abs(vals[i] - edge) < 1e-4) {
          const other = vals === ys ? xs[i] : ys[i];
          if (!pts.some((p) => Math.abs(p - other) < 0.05)) pts.push(other);
        }
      }
      return pts.length;
    };
    expect(touches(ys, 1)).toBe(3);
    expect(touches(xs, 1)).toBe(2);
  });
});
