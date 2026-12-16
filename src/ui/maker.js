// Maker mode: export the studio's artwork as clean SVG or high-resolution PNG.

import { h, clear, toast } from './dom.js';
import { exportSVG, exportPNG, download, safeFilename } from '../export/exporters.js';

const SIZES = [
  { id: 'screen', label: 'Same as screen' },
  { id: '1920x1080', label: '1920 × 1080 (wallpaper)', w: 1920, h: 1080 },
  { id: '2400x2400', label: '2400 × 2400 (square print)', w: 2400, h: 2400 },
  { id: '3600x2400', label: '3600 × 2400 (12×8 in at 300 dpi)', w: 3600, h: 2400 },
  { id: '2480x3508', label: '2480 × 3508 (A4 portrait, 300 dpi)', w: 2480, h: 3508 },
  { id: '4096x4096', label: '4096 × 4096', w: 4096, h: 4096 },
];

export class Maker {
  constructor(panel, { getArtwork, stage }) {
    this.panel = panel;
    this.getArtwork = getArtwork;
    this.stage = stage;
    this.opts = { format: 'svg', size: 'screen', background: true };
  }

  render() {
    const { spec, title } = this.getArtwork();
    const status = h('p', { class: 'muted small', role: 'status', 'aria-live': 'polite' });
    const radio = (name, value, label, note) => h('label', { class: 'choice' },
      h('input', {
        type: 'radio', name, value, checked: this.opts[name] === value,
        on: { change: () => { this.opts[name] = value; this.render(); } },
      }),
      h('span', {}, h('strong', { text: label }), note ? h('span', { class: 'muted small', text: ` ${note}` }) : null));

    const svgNote = {
      curve: 'Real vector paths, one per color run, ready for a plotter or laser cutter.',
      attractor: 'Density layers as merged vector shapes, one path per shade.',
      fractal: 'Color bands as merged vector shapes, one path per band.',
    }[spec.kind];

    const exportBtn = h('button', {
      type: 'button', class: 'btn primary',
      on: {
        click: async () => {
          exportBtn.disabled = true;
          status.textContent = 'Rendering…';
          await new Promise((r) => setTimeout(r, 30));
          try {
            await this.#export(spec, title);
            status.textContent = 'Done. Check your downloads.';
          } catch (e) {
            status.textContent = '';
            toast(e.message || 'Export failed.', { tone: 'error' });
          } finally {
            exportBtn.disabled = false;
          }
        },
      },
    }, `Export ${this.opts.format.toUpperCase()}`);

    clear(this.panel,
      h('h2', { text: 'Maker' }),
      h('p', { class: 'muted', text: `Export "${title}" exactly as it looks in the studio: same formulas, parameters, seed and view.` }),
      h('fieldset', { class: 'ed-section' },
        h('legend', { class: 'ed-heading', text: 'Format' }),
        radio('format', 'svg', 'SVG', svgNote),
        radio('format', 'png', 'PNG', 'Pixels rendered on the GPU at any size up to your device\'s limit.')),
      h('div', { class: 'ed-section ed-grid' },
        h('label', { for: 'maker-size', text: 'Size' }),
        h('select', { id: 'maker-size', on: { change: (e) => { this.opts.size = e.target.value; } } },
          SIZES.map((s) => h('option', { value: s.id, text: s.label, selected: s.id === this.opts.size })))),
      h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', checked: this.opts.background || spec.kind === 'fractal', disabled: spec.kind === 'fractal',
          on: { change: (e) => { this.opts.background = e.target.checked; } },
        }),
        spec.kind === 'fractal' ? ' Background (always on for fractals)' : ' Include the background (off = transparent)'),
      h('div', { class: 'learn-actions' }, exportBtn),
      status,
      h('p', { class: 'muted small', text: 'The SVG includes the formulas, parameters and seed in its description, so you can always regrow the piece.' }));
  }

  #size() {
    const s = SIZES.find((x) => x.id === this.opts.size);
    if (s?.w) return { width: s.w, height: s.h };
    const c = this.stage.canvas;
    return { width: Math.max(64, c.width), height: Math.max(64, c.height) };
  }

  async #export(spec, title) {
    const { width, height } = this.#size();
    // keep the studio's framing: the same center and vertical extent
    const view = this.stage.currentView();
    const background = this.opts.background || spec.kind === 'fractal';
    if (this.opts.format === 'svg') {
      const svg = exportSVG(spec, { width, height, view, background, title });
      download(new Blob([svg], { type: 'image/svg+xml' }), safeFilename(title, 'svg'));
    } else {
      const blob = await exportPNG(spec, { width, height, view, transparent: !background });
      download(blob, safeFilename(title, 'png'));
    }
  }
}
