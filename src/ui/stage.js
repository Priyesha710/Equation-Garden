// The canvas: owns the WebGL renderer, the view (pan and zoom), render scheduling,
// and the small target preview used in learning mode.

import { h } from './dom.js';
import { Renderer } from '../render/renderer.js';

export class Stage {
  constructor(root) {
    this.root = root;
    this.spec = null;
    this.view = null; // null = fit automatically (curves, attractors)
    this.lastView = null;
    this.ghost = null;
    this.axes = false;
    this.onViewChange = null;
    this.raf = 0;
    this.fullTimer = 0;
    this.pendingQuality = 1;

    this.canvas = h('canvas', {
      class: 'stage-canvas', tabindex: '0', role: 'img', 'aria-label': 'Your artwork',
    });
    this.warning = h('p', { class: 'stage-warning', role: 'status', hidden: true });
    this.busy = h('p', { class: 'stage-busy', hidden: true, text: 'Growing…' });
    this.targetBox = h('figure', { class: 'stage-target', hidden: true },
      h('canvas', { class: 'stage-target-canvas', width: '240', height: '160', 'aria-label': 'Target drawing' }),
      h('figcaption', { text: 'Target' }));
    this.targetCanvas = this.targetBox.querySelector('canvas');
    this.scoreBadge = h('div', { class: 'stage-score', hidden: true });

    const zoomBtn = (label, text, fn) => h('button', { type: 'button', class: 'stage-btn', 'aria-label': label, title: label, on: { click: fn } }, text);
    this.controls = h('div', { class: 'stage-controls' },
      zoomBtn('Zoom in', '+', () => this.zoomBy(1 / 1.4)),
      zoomBtn('Zoom out', '−', () => this.zoomBy(1.4)),
      zoomBtn('Fit to the artwork', 'Fit', () => this.fit()),
      this.axesBtn = zoomBtn('Show axes', 'Axes', () => this.setAxes(!this.axes)));

    root.append(this.canvas, this.targetBox, this.scoreBadge, this.warning, this.busy, this.controls);

    try {
      this.renderer = new Renderer(this.canvas, { preserveDrawingBuffer: true });
      this.targetRenderer = null;
    } catch (e) {
      this.renderer = null;
      this.#warn(`${e.message} Equation Garden needs WebGL to draw.`);
    }

    new ResizeObserver(() => this.#resize()).observe(root);
    this.#resize();
    this.#bindPointer();
  }

  #resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.root.clientWidth * dpr));
    const hgt = Math.max(1, Math.round(this.root.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== hgt) {
      this.canvas.width = w;
      this.canvas.height = hgt;
      this.request(1);
    }
  }

  setSpec(spec, { resetView = false, interactive = false } = {}) {
    this.spec = spec;
    if (resetView) this.view = spec.view ? { ...spec.view } : null;
    this.request(interactive ? 0.3 : 1);
  }

  setGhost(spec) {
    this.ghost = spec && spec.kind === 'curve' ? spec : null;
    this.request(1);
  }

  setTarget(spec) {
    this.targetBox.hidden = !spec;
    if (!spec) return;
    try {
      if (!this.targetRenderer) this.targetRenderer = new Renderer(this.targetCanvas);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.targetCanvas.width = 240 * dpr;
      this.targetCanvas.height = 160 * dpr;
      this.targetRenderer.render(spec, { view: spec.view, quality: spec.kind === 'attractor' ? 0.5 : 1 });
    } catch {
      this.targetBox.hidden = true;
    }
  }

  setScore(text, tone) {
    this.scoreBadge.hidden = !text;
    this.scoreBadge.textContent = text || '';
    this.scoreBadge.dataset.tone = tone || '';
  }

  setAxes(on) {
    this.axes = on;
    this.axesBtn.setAttribute('aria-pressed', String(on));
    this.request(1);
  }

  currentView() {
    return this.view || this.lastView;
  }

  fit() {
    this.view = this.spec?.kind === 'fractal' ? { ...(this.spec.view || { cx: -0.5, cy: 0, scale: 1.4 }) } : null;
    this.onViewChange?.(this.view);
    this.request(1);
  }

  zoomBy(f, anchor = null) {
    const v = { ...(this.currentView() || { cx: 0, cy: 0, scale: 1.5 }) };
    if (anchor) {
      // keep the world point under the cursor fixed
      v.cx = anchor.x + (v.cx - anchor.x) * f;
      v.cy = anchor.y + (v.cy - anchor.y) * f;
    }
    v.scale = Math.min(1e6, Math.max(1e-12, v.scale * f));
    this.view = v;
    this.onViewChange?.(this.view);
    this.request(0.3);
  }

  /** Coalesce renders into one per frame; a low-quality render schedules a full one. */
  request(quality = 1) {
    this.pendingQuality = Math.min(this.pendingQuality, quality);
    if (quality < 1) {
      clearTimeout(this.fullTimer);
      this.fullTimer = setTimeout(() => this.request(1), 220);
    }
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const q = this.pendingQuality;
      this.pendingQuality = 1;
      this.#draw(q);
    });
  }

  #draw(quality) {
    if (!this.renderer || !this.spec) return;
    const slow = this.spec.kind === 'attractor' && quality === 1;
    if (slow) this.busy.hidden = false;
    // let the "Growing…" label paint before a heavy CPU render
    const run = () => {
      try {
        const res = this.renderer.render(this.spec, { view: this.view, quality, ghost: this.ghost, axes: this.axes });
        this.lastView = res.view;
        this.#warn(res.warning);
      } catch (e) {
        this.#warn(e.message);
      } finally {
        this.busy.hidden = true;
      }
    };
    if (slow) setTimeout(run, 0); else run();
  }

  #warn(msg) {
    this.warning.hidden = !msg;
    this.warning.textContent = msg || '';
  }

  #worldAt(clientX, clientY) {
    const v = this.currentView();
    const r = this.canvas.getBoundingClientRect();
    const unit = (2 * v.scale) / r.height;
    return { x: v.cx + (clientX - r.left - r.width / 2) * unit, y: v.cy - (clientY - r.top - r.height / 2) * unit };
  }

  #bindPointer() {
    let drag = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.currentView()) return;
      drag = { x: e.clientX, y: e.clientY, view: { ...this.currentView() } };
      this.canvas.setPointerCapture(e.pointerId);
      this.canvas.classList.add('dragging');
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const r = this.canvas.getBoundingClientRect();
      const unit = (2 * drag.view.scale) / r.height;
      this.view = { cx: drag.view.cx - (e.clientX - drag.x) * unit, cy: drag.view.cy + (e.clientY - drag.y) * unit, scale: drag.view.scale };
      this.request(0.3);
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      this.canvas.classList.remove('dragging');
      this.onViewChange?.(this.view);
      this.request(1);
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.addEventListener('wheel', (e) => {
      if (!this.currentView()) return;
      e.preventDefault();
      const f = Math.exp(Math.max(-1, Math.min(1, e.deltaY * 0.0015)));
      this.zoomBy(f, this.#worldAt(e.clientX, e.clientY));
    }, { passive: false });
    this.canvas.addEventListener('keydown', (e) => {
      const v = this.currentView();
      if (!v) return;
      const stepPan = v.scale * 0.1;
      const moves = { ArrowLeft: [-stepPan, 0], ArrowRight: [stepPan, 0], ArrowUp: [0, stepPan], ArrowDown: [0, -stepPan] };
      if (moves[e.key]) {
        e.preventDefault();
        this.view = { ...v, cx: v.cx + moves[e.key][0], cy: v.cy + moves[e.key][1] };
        this.onViewChange?.(this.view);
        this.request(0.3);
      } else if (e.key === '+' || e.key === '=') { e.preventDefault(); this.zoomBy(1 / 1.25); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); this.zoomBy(1.25); }
      else if (e.key === '0') { e.preventDefault(); this.fit(); }
    });
  }

  /** A small image of the current canvas for the gallery, as a data URL. */
  thumbnail(width = 360, height = 240) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    const sw = this.canvas.width, sh = this.canvas.height;
    const scale = Math.max(width / sw, height / sh);
    const dw = sw * scale, dh = sh * scale;
    ctx.drawImage(this.canvas, (width - dw) / 2, (height - dh) / 2, dw, dh);
    let url = c.toDataURL('image/webp', 0.8);
    if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', 0.82);
    return url.length <= 110000 ? url : c.toDataURL('image/jpeg', 0.6);
  }
}
