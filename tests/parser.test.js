import { describe, it, expect } from 'vitest';
import { parse, compileJS, compileGLSL, FormulaError, glslFloat, LIMITS } from '../src/math/parser.js';

const VARS = ['x', 'y', 't', 'a', 'b', 'c', 'd'];
const run = (src, env = {}) => {
  const slots = Object.fromEntries(VARS.map((v, i) => [v, i]));
  const s = new Float64Array(VARS.map((v) => env[v] ?? 0));
  return compileJS(parse(src, { vars: VARS }), slots)(s);
};

describe('parser: math', () => {
  it('follows operator precedence', () => {
    expect(run('1 + 2 * 3')).toBe(7);
    expect(run('2^3^2')).toBe(512); // right-associative
    expect(run('-2^2')).toBe(-4); // unary minus binds looser than ^
    expect(run('2^-1')).toBe(0.5);
    expect(run('(1 + 2) * 3')).toBe(9);
    expect(run('7 % 3')).toBe(1);
    expect(run('-7 % 3')).toBe(2); // floored modulo, like GLSL mod()
  });

  it('supports implicit multiplication', () => {
    expect(run('2x', { x: 3 })).toBe(6);
    expect(run('2pi')).toBeCloseTo(2 * Math.PI);
    expect(run('3(t + 1)', { t: 1 })).toBe(6);
    expect(run('2cos(0)')).toBe(2);
    expect(run('x y', { x: 2, y: 5 })).toBe(10);
    expect(run('2x^2', { x: 3 })).toBe(18);
  });

  it('knows functions and constants', () => {
    expect(run('sin(pi/2)')).toBeCloseTo(1);
    expect(run('atan(1, 1)')).toBeCloseTo(Math.PI / 4);
    expect(run('atan(1)')).toBeCloseTo(Math.PI / 4);
    expect(run('clamp(5, 0, 1)')).toBe(1);
    expect(run('mix(0, 10, 0.25)')).toBe(2.5);
    expect(run('hypot(3, 4)')).toBe(5);
    expect(run('fract(2.75)')).toBe(0.75);
    expect(run('tau')).toBeCloseTo(2 * Math.PI);
    expect(run('SIN(0) + Cos(0)')).toBe(1);
    expect(run('2 ** 3')).toBe(8);
    expect(run('2 × 3 − 1')).toBe(5);
  });

  it('handles negative bases like the shader', () => {
    expect(run('(-2)^3')).toBe(-8);
    expect(run('(-2)^2')).toBe(4);
    expect(Number.isNaN(run('(-2)^0.5'))).toBe(true);
  });
});

describe('parser: safety', () => {
  const bad = [
    'alert(1)', 'constructor', '__proto__', 'x.constructor', 'this', 'window', 'eval("1")',
    'Function("return 1")()', 'x[0]', '`x`', "'a'", 'x; y', 'x = 1', '{}', 'x => x', 'import("x")',
    'valueOf', 'toString()', 'hasOwnProperty', 'z', 'sin', 'sin(1, 2)', 'atan(1, 2, 3)', '1 +', '(1', '1)', '',
    'x(2)', '1e999',
  ];
  for (const src of bad) {
    it(`rejects ${JSON.stringify(src)}`, () => {
      expect(() => parse(src, { vars: VARS })).toThrow(FormulaError);
    });
  }

  it('limits length, size and depth', () => {
    expect(() => parse('x+'.repeat(200) + 'x', { vars: VARS })).toThrow(/characters|too long/);
    expect(() => parse('('.repeat(60) + 'x' + ')'.repeat(60), { vars: VARS })).toThrow(FormulaError);
    expect(() => parse('1'.padEnd(LIMITS.maxLength + 1, '1'), { vars: VARS })).toThrow(/characters/);
  });

  it('only allows the variables it is given', () => {
    expect(() => parse('t', { vars: ['x', 'y'] })).toThrow(/Unknown name "t"/);
    expect(() => parse('x', { vars: ['x'] })).not.toThrow();
  });

  it('reports where the problem is', () => {
    try {
      parse('sin(t) + $', { vars: VARS });
    } catch (e) {
      expect(e.position).toBe(9);
    }
  });
});

describe('GLSL output', () => {
  const names = Object.fromEntries(VARS.map((v) => [v, v]));
  const glsl = (src) => compileGLSL(parse(src, { vars: VARS }), names);

  it('writes float literals', () => {
    expect(glslFloat(2)).toBe('2.0');
    expect(glslFloat(-0.5)).toBe('(-0.5)');
    expect(glslFloat(1e-7)).toBe('1.0e-7');
    expect(glslFloat(1.5e-7)).toBe('1.5e-7');
    expect(glslFloat(-0)).toBe('0.0');
  });

  it('only emits whitelisted tokens', () => {
    const out = glsl('x^2 - y^2 + sin(a*t) % 2 + atan(y, x) + sinh(c) + pow(d, 3)');
    const idents = out.match(/[A-Za-z_][A-Za-z0-9_]*/g);
    const allowed = new Set([...VARS, 'sin', 'atan', 'eg_mod', 'eg_sinh', 'eg_pow', 'e']);
    for (const id of idents) expect(allowed.has(id)).toBe(true);
  });

  it('expands small integer powers of simple values', () => {
    expect(glsl('x^2')).toBe('(x*x)');
    expect(glsl('x^3')).toBe('(x*x*x)');
    expect(glsl('(x+1)^2')).toBe('eg_pow((x + 1.0), 2.0)');
  });
});
