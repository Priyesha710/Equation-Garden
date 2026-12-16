// A small, safe math-expression language.
//
// Formulas are tokenized and parsed into an AST made only of numbers, whitelisted
// variables, whitelisted functions and arithmetic operators. Nothing a user types is
// ever handed to eval/new Function: the AST is compiled into JavaScript closures (for
// the CPU) or into a GLSL expression built only from AST nodes (for the GPU).

export const LIMITS = { maxLength: 300, maxNodes: 250, maxDepth: 40 };

export const CONSTANTS = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
  phi: (1 + Math.sqrt(5)) / 2,
};

// name -> [minArgs, maxArgs]
export const FUNCTIONS = {
  sin: [1, 1], cos: [1, 1], tan: [1, 1],
  asin: [1, 1], acos: [1, 1], atan: [1, 2],
  sinh: [1, 1], cosh: [1, 1], tanh: [1, 1],
  abs: [1, 1], sqrt: [1, 1], exp: [1, 1],
  log: [1, 1], ln: [1, 1],
  floor: [1, 1], ceil: [1, 1], round: [1, 1], fract: [1, 1], sign: [1, 1],
  min: [2, 2], max: [2, 2], pow: [2, 2], mod: [2, 2], hypot: [2, 2],
  clamp: [3, 3], mix: [3, 3],
};

export class FormulaError extends Error {
  constructor(message, position = -1) {
    super(message);
    this.name = 'FormulaError';
    this.position = position;
  }
}

// ---------------------------------------------------------------- tokenizer

const NUMBER_RE = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*/;
const OPERATORS = new Set(['+', '-', '*', '/', '^', '%', '(', ')', ',']);

export function tokenize(src) {
  if (typeof src !== 'string') throw new FormulaError('A formula must be text.');
  if (src.length > LIMITS.maxLength) {
    throw new FormulaError(`Formulas are limited to ${LIMITS.maxLength} characters.`);
  }
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { i++; continue; }
    const rest = src.slice(i);
    let m = NUMBER_RE.exec(rest);
    if (m) {
      const value = Number(m[0]);
      if (!Number.isFinite(value)) throw new FormulaError(`The number "${m[0]}" is too large.`, i);
      tokens.push({ type: 'num', value, text: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    m = IDENT_RE.exec(rest);
    if (m) {
      tokens.push({ type: 'ident', text: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (ch === '*' && src[i + 1] === '*') { // allow ** as a synonym for ^
      tokens.push({ type: 'op', text: '^', pos: i });
      i += 2;
      continue;
    }
    if (ch === '×' || ch === '·') { tokens.push({ type: 'op', text: '*', pos: i }); i++; continue; }
    if (ch === '−') { tokens.push({ type: 'op', text: '-', pos: i }); i++; continue; }
    if (OPERATORS.has(ch)) { tokens.push({ type: 'op', text: ch, pos: i }); i++; continue; }
    throw new FormulaError(`Unexpected character "${ch}".`, i);
  }
  tokens.push({ type: 'end', text: '', pos: src.length });
  return tokens;
}

// ---------------------------------------------------------------- parser

/**
 * Parse a formula into an AST.
 * @param {string} src
 * @param {{ vars: string[] }} options  the variables this formula may use
 */
export function parse(src, { vars }) {
  const allowedVars = new Set(vars);
  const tokens = tokenize(src);
  let pos = 0;
  let nodes = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const isOp = (t, text) => t.type === 'op' && t.text === text;
  const node = (n, depth) => {
    if (++nodes > LIMITS.maxNodes) throw new FormulaError('This formula is too long to draw quickly. Try simplifying it.');
    if (depth > LIMITS.maxDepth) throw new FormulaError('This formula is nested too deeply.');
    return n;
  };
  const expect = (text) => {
    const t = next();
    if (!isOp(t, text)) {
      throw new FormulaError(t.type === 'end' ? `Missing "${text}" at the end.` : `Expected "${text}" but found "${t.text}".`, t.pos);
    }
  };
  // Does this token start a value (for implicit multiplication like 2x, 3sin(t), (a)(b))?
  const startsPrimary = (t) => t.type === 'num' || t.type === 'ident' || isOp(t, '(');

  function parseExpression(depth) {
    let left = parseTerm(depth + 1);
    for (;;) {
      const t = peek();
      if (isOp(t, '+') || isOp(t, '-')) {
        next();
        const right = parseTerm(depth + 1);
        left = node({ type: 'bin', op: t.text, left, right }, depth);
      } else return left;
    }
  }

  function parseTerm(depth) {
    let left = parseUnary(depth + 1);
    for (;;) {
      const t = peek();
      if (isOp(t, '*') || isOp(t, '/') || isOp(t, '%')) {
        next();
        const right = parseUnary(depth + 1);
        left = node({ type: 'bin', op: t.text, left, right }, depth);
      } else if (startsPrimary(t)) {
        // implicit multiplication: 2x, 3(t+1), 2pi, x y
        const right = parsePower(depth + 1);
        left = node({ type: 'bin', op: '*', left, right }, depth);
      } else return left;
    }
  }

  function parseUnary(depth) {
    const t = peek();
    if (isOp(t, '-') || isOp(t, '+')) {
      next();
      const arg = parseUnary(depth + 1);
      return t.text === '-' ? node({ type: 'neg', arg }, depth) : arg;
    }
    return parsePower(depth + 1);
  }

  function parsePower(depth) {
    const base = parsePrimary(depth + 1);
    if (isOp(peek(), '^')) {
      next();
      const exponent = parseUnary(depth + 1); // right-associative; allows 2^-1
      return node({ type: 'bin', op: '^', left: base, right: exponent }, depth);
    }
    return base;
  }

  function parsePrimary(depth) {
    const t = next();
    if (t.type === 'num') return node({ type: 'num', value: t.value }, depth);
    if (isOp(t, '(')) {
      const inner = parseExpression(depth + 1);
      expect(')');
      return inner;
    }
    if (t.type === 'ident') {
      const name = t.text;
      const lower = name.toLowerCase();
      if (isOp(peek(), '(')) {
        if (!Object.prototype.hasOwnProperty.call(FUNCTIONS, lower)) {
          if (allowedVars.has(name)) {
            throw new FormulaError(`"${name}" is a variable, not a function. To multiply, write ${name}*(...).`, t.pos);
          }
          throw new FormulaError(`Unknown function "${name}". Try one of: ${Object.keys(FUNCTIONS).join(', ')}.`, t.pos);
        }
        next(); // (
        const args = [];
        if (!isOp(peek(), ')')) {
          args.push(parseExpression(depth + 1));
          while (isOp(peek(), ',')) { next(); args.push(parseExpression(depth + 1)); }
        }
        expect(')');
        const [min, max] = FUNCTIONS[lower];
        if (args.length < min || args.length > max) {
          const want = min === max ? `${min}` : `${min} or ${max}`;
          throw new FormulaError(`${lower}() takes ${want} input${max > 1 ? 's' : ''}, not ${args.length}.`, t.pos);
        }
        return node({ type: 'call', name: lower, args }, depth);
      }
      if (allowedVars.has(name)) return node({ type: 'var', name }, depth);
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, lower)) {
        return node({ type: 'num', value: CONSTANTS[lower], constant: lower }, depth);
      }
      if (Object.prototype.hasOwnProperty.call(FUNCTIONS, lower)) {
        throw new FormulaError(`${lower} needs parentheses, like ${lower}(t).`, t.pos);
      }
      throw new FormulaError(`Unknown name "${name}". You can use ${[...allowedVars].join(', ')} and pi, tau, e, phi.`, t.pos);
    }
    if (t.type === 'end') throw new FormulaError('The formula ends too early.', t.pos);
    throw new FormulaError(`Unexpected "${t.text}".`, t.pos);
  }

  if (peek().type === 'end') throw new FormulaError('Write a formula here.', 0);
  const ast = parseExpression(0);
  const trailing = peek();
  if (trailing.type !== 'end') throw new FormulaError(`Unexpected "${trailing.text}".`, trailing.pos);
  return ast;
}

// ---------------------------------------------------------------- JS compiler

const jsMod = (a, b) => a - b * Math.floor(a / b);
const jsPow = (b, e) => {
  if (b < 0 && Number.isInteger(e)) return Math.pow(b, e);
  return Math.pow(Math.abs(b), e) * (b < 0 ? NaN : 1);
};
const JS_FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  abs: Math.abs, sqrt: Math.sqrt, exp: Math.exp,
  log: Math.log, ln: Math.log,
  floor: Math.floor, ceil: Math.ceil, round: Math.round,
  fract: (x) => x - Math.floor(x), sign: Math.sign,
  min: Math.min, max: Math.max, pow: jsPow, mod: jsMod, hypot: Math.hypot,
  clamp: (x, lo, hi) => Math.min(Math.max(x, lo), hi),
  mix: (a, b, t) => a + (b - a) * t,
};

/**
 * Compile an AST into a fast closure. `slots` maps variable names to indexes in the
 * Float64Array the returned function reads.
 */
export function compileJS(ast, slots) {
  const c = (n) => {
    switch (n.type) {
      case 'num': { const v = n.value; return () => v; }
      case 'var': {
        const i = slots[n.name];
        if (i === undefined) throw new FormulaError(`Variable "${n.name}" is not available here.`);
        return (s) => s[i];
      }
      case 'neg': { const a = c(n.arg); return (s) => -a(s); }
      case 'bin': {
        const a = c(n.left), b = c(n.right);
        switch (n.op) {
          case '+': return (s) => a(s) + b(s);
          case '-': return (s) => a(s) - b(s);
          case '*': return (s) => a(s) * b(s);
          case '/': return (s) => a(s) / b(s);
          case '%': return (s) => jsMod(a(s), b(s));
          case '^':
            if (n.right.type === 'num' && n.right.value === 2) return (s) => { const v = a(s); return v * v; };
            return (s) => jsPow(a(s), b(s));
        }
        break;
      }
      case 'call': {
        const args = n.args.map(c);
        if (n.name === 'atan') {
          if (args.length === 2) { const [y, x] = args; return (s) => Math.atan2(y(s), x(s)); }
          const [x] = args; return (s) => Math.atan(x(s));
        }
        const f = JS_FUNCS[n.name];
        if (args.length === 1) { const [x] = args; return (s) => f(x(s)); }
        if (args.length === 2) { const [x, y] = args; return (s) => f(x(s), y(s)); }
        const [x, y, z] = args; return (s) => f(x(s), y(s), z(s));
      }
    }
    throw new FormulaError('Unsupported formula.');
  };
  return c(ast);
}

// ---------------------------------------------------------------- GLSL compiler

/** Helper functions every generated shader includes (GLSL ES 1.00). */
export const GLSL_HELPERS = `
float eg_mod(float a, float b) { return a - b * floor(a / b); }
float eg_pow(float b, float e) {
  if (b >= 0.0) return pow(b, e);
  if (abs(e - floor(e + 0.5)) < 1e-6) {
    float r = pow(-b, e);
    return eg_mod(floor(e + 0.5), 2.0) == 1.0 ? -r : r;
  }
  return 0.0;
}
float eg_sinh(float x) { float a = exp(clamp(x, -80.0, 80.0)); return 0.5 * (a - 1.0 / a); }
float eg_cosh(float x) { float a = exp(clamp(x, -80.0, 80.0)); return 0.5 * (a + 1.0 / a); }
float eg_tanh(float x) { float a = exp(2.0 * clamp(x, -40.0, 40.0)); return (a - 1.0) / (a + 1.0); }
float eg_round(float x) { return floor(x + 0.5); }
float eg_hypot(float a, float b) { return sqrt(a * a + b * b); }
`;

const GLSL_FUNCS = {
  sin: 'sin', cos: 'cos', tan: 'tan', asin: 'asin', acos: 'acos',
  sinh: 'eg_sinh', cosh: 'eg_cosh', tanh: 'eg_tanh',
  abs: 'abs', sqrt: 'sqrt', exp: 'exp', log: 'log', ln: 'log',
  floor: 'floor', ceil: 'ceil', round: 'eg_round', fract: 'fract', sign: 'sign',
  min: 'min', max: 'max', pow: 'eg_pow', mod: 'eg_mod', hypot: 'eg_hypot',
  clamp: 'clamp', mix: 'mix',
};

export function glslFloat(v) {
  if (!Number.isFinite(v)) throw new FormulaError('Numbers must be finite.');
  if (Object.is(v, -0)) v = 0;
  let s = String(Math.abs(v));
  if (!/[.e]/.test(s)) s += '.0';
  else if (/e/.test(s) && !/\./.test(s)) s = s.replace('e', '.0e');
  return v < 0 ? `(-${s})` : s;
}

/**
 * Compile an AST into a GLSL expression. `names` maps variable names to GLSL
 * identifiers chosen by the caller; only these, numeric literals and the
 * whitelisted functions above can appear in the output.
 */
export function compileGLSL(ast, names) {
  const g = (n) => {
    switch (n.type) {
      case 'num': return glslFloat(n.value);
      case 'var': {
        const id = names[n.name];
        if (!id) throw new FormulaError(`Variable "${n.name}" is not available here.`);
        return id;
      }
      case 'neg': return `(-${g(n.arg)})`;
      case 'bin': {
        const a = g(n.left), b = g(n.right);
        if (n.op === '^') {
          if (n.right.type === 'num' && Number.isInteger(n.right.value) && n.right.value >= 2 && n.right.value <= 4 &&
              (n.left.type === 'var' || n.left.type === 'num')) {
            return `(${Array(n.right.value).fill(a).join('*')})`;
          }
          return `eg_pow(${a}, ${b})`;
        }
        if (n.op === '%') return `eg_mod(${a}, ${b})`;
        return `(${a} ${n.op} ${b})`;
      }
      case 'call': {
        const args = n.args.map(g);
        if (n.name === 'atan') return args.length === 2 ? `atan(${args[0]}, ${args[1]})` : `atan(${args[0]})`;
        return `${GLSL_FUNCS[n.name]}(${args.join(', ')})`;
      }
    }
    throw new FormulaError('Unsupported formula.');
  };
  return g(ast);
}

/** Which variables does this AST read? */
export function usedVars(ast, out = new Set()) {
  if (ast.type === 'var') out.add(ast.name);
  else if (ast.type === 'neg') usedVars(ast.arg, out);
  else if (ast.type === 'bin') { usedVars(ast.left, out); usedVars(ast.right, out); }
  else if (ast.type === 'call') ast.args.forEach((a) => usedVars(a, out));
  return out;
}
