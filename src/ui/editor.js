// The formula editor: two formula fields, a–d sliders, settings for the kind of art,
// palette and seed. It owns a working copy of the spec and reports every valid change.

import { h, clear, formatNumber } from './dom.js';
import { parse, compileJS, usedVars, FormulaError } from '../math/parser.js';
import { KINDS, PARAMS, LIMITS, cloneSpec, paramsFromSeed, checkFormula } from '../art/spec.js';
import { PALETTES } from '../art/palette.js';
import { PRESETS } from '../art/presets.js';
import { isValidSeed, randomSeed } from '../math/random.js';
import { MAX_FRACTAL_ITER } from '../render/renderer.js';

/** Evaluate a constant expression such as "6pi" or "2*pi/3". */
export function evalConstant(src) {
  const ast = parse(String(src), { vars: [] });
  const v = compileJS(ast, {})(new Float64Array(0));
  if (!Number.isFinite(v)) throw new FormulaError('That is not a finite number.');
  return v;
}

let uid = 0;

export class Editor {
  /**
   * @param {HTMLElement} root
   * @param {{ onChange(spec, info): void, onPreset?(preset): void }} handlers
   */
  constructor(root, { onChange, onPreset }) {
    this.root = root;
    this.onChange = onChange;
    this.onPreset = onPreset;
    this.mode = 'studio';
    this.spec = null;
    this.presetId = null;
  }

  setMode(mode) {
    this.mode = mode;
    if (this.spec) this.render();
  }

  setSpec(spec, { presetId = null } = {}) {
    this.spec = cloneSpec(spec);
    this.presetId = presetId;
    this.render();
  }

  #emit(interactive = false) {
    this.onChange(cloneSpec(this.spec), { interactive });
  }

  render() {
    const s = this.spec;
    const kind = KINDS[s.kind];
    const id = `ed${++uid}`;
    const studio = this.mode === 'studio';

    const sections = [];

    if (studio) {
      const select = h('select', {
        id: `${id}-preset`,
        on: {
          change: (e) => {
            const p = PRESETS.find((x) => x.id === e.target.value);
            if (p && this.onPreset) this.onPreset(p);
          },
        },
      },
      h('option', { value: '', text: this.presetId ? 'Start from a preset…' : 'Your own formula', selected: !this.presetId }),
      Object.entries(KINDS).map(([k, info]) => h('optgroup', { label: `${info.label}s` },
        PRESETS.filter((p) => p.spec.kind === k).map((p) => h('option', { value: p.id, text: p.name, selected: p.id === this.presetId })))));
      const preset = PRESETS.find((p) => p.id === this.presetId);
      sections.push(h('section', { class: 'ed-section' },
        h('label', { class: 'ed-label', for: `${id}-preset`, text: 'Start from' }),
        select,
        h('p', { class: 'ed-note', text: preset ? preset.note : kind.blurb })));
    }

    // formulas
    const formulaField = (key, label) => {
      const inputId = `${id}-${key}`;
      const err = h('p', { class: 'ed-error', id: `${inputId}-err`, role: 'alert' });
      const input = h('input', {
        id: inputId, class: 'formula', type: 'text', value: s[key], spellcheck: 'false', autocomplete: 'off',
        autocapitalize: 'off', 'aria-describedby': `${inputId}-err`, maxlength: '300',
        on: {
          input: (e) => {
            const src = e.target.value;
            const problem = checkFormula(s.kind, src);
            if (problem) {
              input.setAttribute('aria-invalid', 'true');
              err.textContent = problem.position >= 0 ? `${problem.message} (at character ${problem.position + 1})` : problem.message;
              return;
            }
            input.removeAttribute('aria-invalid');
            err.textContent = '';
            s[key] = src;
            this.#refreshParamUse();
            this.#emit();
          },
        },
      });
      return h('div', { class: 'ed-formula' },
        h('label', { for: inputId, class: 'ed-formula-label', text: label }), input, err);
    };
    sections.push(h('section', { class: 'ed-section' },
      h('h3', { class: 'ed-heading', text: `${kind.label} formulas` }),
      formulaField('fx', kind.xLabel),
      formulaField('fy', kind.yLabel),
      h('p', { class: 'ed-note', text: `Variables: ${kind.vars.join(', ')}. Functions like sin, cos, exp, abs, sqrt, atan(y, x). Constants pi, tau, e, phi.` })));

    // parameters
    this.paramRows = {};
    const paramRows = PARAMS.map((p) => {
      const [lo, hi] = s.ranges[p];
      const step = Math.max((hi - lo) / 1000, 0.0001);
      const rid = `${id}-${p}`;
      const num = h('input', {
        type: 'number', class: 'ed-num', value: formatNumber(s.params[p]), step: 'any', 'aria-label': `${p} value`,
        on: {
          change: (e) => {
            const v = Number(e.target.value);
            if (!Number.isFinite(v)) { e.target.value = formatNumber(s.params[p]); return; }
            s.params[p] = Math.max(-LIMITS.param, Math.min(LIMITS.param, v));
            if (v < s.ranges[p][0]) s.ranges[p][0] = v;
            if (v > s.ranges[p][1]) s.ranges[p][1] = v;
            range.min = String(s.ranges[p][0]); range.max = String(s.ranges[p][1]);
            range.value = String(s.params[p]);
            this.#emit();
          },
        },
      });
      const range = h('input', {
        type: 'range', id: rid, min: String(lo), max: String(hi), step: String(step), value: String(s.params[p]),
        on: {
          input: (e) => { s.params[p] = Number(e.target.value); num.value = formatNumber(s.params[p]); this.#emit(true); },
          change: () => this.#emit(false),
        },
      });
      const row = h('div', { class: 'ed-param' },
        h('label', { for: rid, class: 'ed-param-name', text: p }), range, num,
        h('span', { class: 'ed-unused', text: 'unused' }));
      this.paramRows[p] = row;
      return row;
    });
    sections.push(h('section', { class: 'ed-section' },
      h('h3', { class: 'ed-heading', text: 'Parameters' }), paramRows));

    // kind-specific settings
    sections.push(h('section', { class: 'ed-section' },
      h('h3', { class: 'ed-heading', text: 'Settings' }), this.#kindSettings(id)));

    // look
    const paletteSel = h('select', {
      id: `${id}-palette`,
      on: { change: (e) => { s.palette = e.target.value; this.#emit(); } },
    }, Object.entries(PALETTES).map(([k, p]) => h('option', { value: k, text: p.label, selected: k === s.palette })));
    const shift = h('input', {
      type: 'range', id: `${id}-shift`, min: '-0.5', max: '0.5', step: '0.01', value: String(s.shift),
      on: { input: (e) => { s.shift = Number(e.target.value); this.#emit(true); }, change: () => this.#emit(false) },
    });
    sections.push(h('section', { class: 'ed-section ed-grid' },
      h('label', { for: `${id}-palette`, text: 'Palette' }), paletteSel,
      h('label', { for: `${id}-shift`, text: 'Hue shift' }), shift));

    // seed
    if (studio) {
      const seedInput = h('input', {
        type: 'number', id: `${id}-seed`, min: '0', max: '4294967295', step: '1', value: String(s.seed), class: 'ed-seed',
        on: {
          change: (e) => {
            const v = Number(e.target.value);
            if (!isValidSeed(v)) { e.target.value = String(s.seed); return; }
            s.seed = v;
            this.#emit();
          },
        },
      });
      const reseed = h('button', {
        type: 'button', class: 'btn small',
        on: {
          click: () => {
            s.seed = randomSeed();
            s.params = paramsFromSeed(s, s.seed);
            this.presetId = null;
            this.render();
            this.#emit();
          },
        },
      }, 'Grow from a new seed');
      const regrow = h('button', {
        type: 'button', class: 'btn small ghost',
        title: 'Set a–d from this seed',
        on: {
          click: () => {
            s.params = paramsFromSeed(s, s.seed);
            this.render();
            this.#emit();
          },
        },
      }, 'Regrow from this seed');
      sections.push(h('section', { class: 'ed-section' },
        h('h3', { class: 'ed-heading', text: 'Seed' }),
        h('div', { class: 'ed-row' }, h('label', { for: `${id}-seed`, class: 'visually-hidden', text: 'Seed' }), seedInput, reseed, regrow),
        h('p', { class: 'ed-note', text: 'A seed picks a–d inside each slider\'s range and the attractor\'s starting point. The same seed always grows the same art.' })));
    }

    clear(this.root, sections);
    this.#refreshParamUse();
  }

  #kindSettings(id) {
    const s = this.spec;
    const field = (label, key, attrs, parseValue = Number) => {
      const fid = `${id}-${key}`;
      const err = h('span', { class: 'ed-error inline', role: 'alert' });
      const input = h('input', {
        id: fid, value: typeof s[key] === 'number' ? formatNumber(s[key]) : s[key], ...attrs,
        on: {
          change: (e) => {
            try {
              let v = parseValue(e.target.value);
              if (!Number.isFinite(v)) throw new Error('Enter a number.');
              if (attrs.min !== undefined) v = Math.max(Number(attrs.min), v);
              if (attrs.max !== undefined) v = Math.min(Number(attrs.max), v);
              if (attrs.step === '1') v = Math.round(v);
              s[key] = v;
              err.textContent = '';
              input.removeAttribute('aria-invalid');
              this.#emit();
            } catch (ex) {
              err.textContent = ex.message;
              input.setAttribute('aria-invalid', 'true');
            }
          },
        },
      });
      return [h('label', { for: fid, text: label }), h('span', { class: 'ed-cell' }, input, err)];
    };
    if (s.kind === 'curve') {
      return h('div', { class: 'ed-grid' },
        field('t from', 't0', { type: 'text', inputmode: 'decimal', title: 'A number or expression, like 0 or -2pi' }, evalConstant),
        field('t to', 't1', { type: 'text', inputmode: 'decimal', title: 'A number or expression, like 6pi' }, evalConstant),
        field('Samples', 'samples', { type: 'number', min: LIMITS.curve.samples[0], max: LIMITS.curve.samples[1], step: '1' }),
        field('Line width', 'width', { type: 'number', min: 0.25, max: 12, step: '0.25' }));
    }
    if (s.kind === 'attractor') {
      return h('div', { class: 'ed-grid' },
        field('Points', 'points', { type: 'number', min: LIMITS.attractor.points[0], max: LIMITS.attractor.points[1], step: '1' }));
    }
    const initId = `${id}-init`;
    return h('div', { class: 'ed-grid' },
      field('Iterations', 'iter', { type: 'number', min: LIMITS.fractal.iter[0], max: MAX_FRACTAL_ITER, step: '1' }),
      field('Escape radius', 'bailout', { type: 'number', min: LIMITS.fractal.bailout[0], max: LIMITS.fractal.bailout[1], step: 'any' }),
      h('label', { for: initId, text: 'Start (x, y) at' }),
      h('select', { id: initId, on: { change: (e) => { s.init = e.target.value; this.#emit(); } } },
        h('option', { value: 'zero', text: '0 (Mandelbrot-style)', selected: s.init === 'zero' }),
        h('option', { value: 'pixel', text: 'the pixel (u, v) (Julia-style)', selected: s.init === 'pixel' })));
  }

  #refreshParamUse() {
    const vars = KINDS[this.spec.kind].vars;
    const used = new Set();
    for (const f of [this.spec.fx, this.spec.fy]) {
      try { usedVars(parse(f, { vars }), used); } catch { /* shown elsewhere */ }
    }
    for (const p of PARAMS) this.paramRows?.[p]?.classList.toggle('is-unused', !used.has(p));
  }
}
