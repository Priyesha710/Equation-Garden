// Learning mode: pick a challenge, read the lesson, edit until your drawing matches.

import { h, clear, toast, debounce } from './dom.js';
import { CHALLENGES, challengeById } from '../learn/challenges.js';
import { scoreAttempt, PASS_SCORE } from '../learn/score.js';
import { listProgress, saveProgress } from '../data/store.js';
import { sanitizeSpec, cloneSpec } from '../art/spec.js';

function progressFill(fraction) {
  const el = h('div', { class: 'progress-fill' });
  el.style.width = `${fraction * 100}%`; // CSSOM, allowed by the page's style-src 'self'
  return el;
}

export class Learn {
  constructor(panel, { editor, stage, onNavigate }) {
    this.panel = panel;
    this.editor = editor;
    this.stage = stage;
    this.onNavigate = onNavigate;
    this.progress = {};
    this.challenge = null;
    this.spec = null;
    this.hintsShown = 0;
    this.lastScore = null;
    this.liveScore = debounce(() => this.#score(false), 300);
  }

  async refreshProgress() {
    try {
      this.progress = await listProgress();
    } catch (e) {
      toast(e.message, { tone: 'error' });
    }
    if (!this.challenge) this.renderList();
    else this.#renderStatus();
  }

  /** Show the list of challenges. */
  renderList() {
    this.challenge = null;
    this.stage.setTarget(null);
    this.stage.setGhost(null);
    this.stage.setScore(null);
    const done = CHALLENGES.filter((c) => this.progress[c.id]?.completed).length;
    const levels = [...new Set(CHALLENGES.map((c) => c.level))];
    clear(this.panel,
      h('div', { class: 'learn-head' },
        h('h2', { text: 'Learn by growing' }),
        h('p', { class: 'muted', text: 'Each challenge teaches one idea. Change the formulas or sliders until your drawing matches the faint target. A score of 90 or more grows the challenge.' }),
        h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(CHALLENGES.length), 'aria-valuenow': String(done), 'aria-label': 'Challenges completed' },
          progressFill(done / CHALLENGES.length)),
        h('p', { class: 'muted small', text: `${done} of ${CHALLENGES.length} grown` })),
      levels.map((level) => h('section', { class: 'learn-level' },
        h('h3', { text: level }),
        h('ol', { class: 'challenge-list' },
          CHALLENGES.filter((c) => c.level === level).map((c) => {
            const p = this.progress[c.id];
            const status = p?.completed ? 'Grown' : p?.best_score ? `Best ${Math.round(p.best_score)}%` : 'New';
            return h('li', {},
              h('button', { type: 'button', class: `challenge-item${p?.completed ? ' done' : ''}`, on: { click: () => this.onNavigate(`#/learn/${c.id}`) } },
                h('span', { class: 'challenge-mark', 'aria-hidden': 'true', text: p?.completed ? '✿' : '○' }),
                h('span', { class: 'challenge-text' },
                  h('span', { class: 'challenge-title', text: c.title }),
                  h('span', { class: 'challenge-concept', text: c.concept })),
                h('span', { class: 'challenge-status', text: status })));
          })))));
  }

  open(id) {
    const c = challengeById(id);
    if (!c) { this.renderList(); return; }
    this.challenge = c;
    this.hintsShown = 0;
    this.lastScore = null;
    const saved = this.progress[c.id];
    this.spec = cloneSpec(c.starter);
    this.#renderChallenge();
    if (saved?.completed) {
      this.statusEl.textContent = 'You already grew this one. Explore freely, or load your solution.';
    }
    this.#loadSpec(this.spec);
  }

  #loadSpec(spec) {
    this.spec = cloneSpec(spec);
    this.editor.setMode('learn');
    this.editor.setSpec(this.spec);
    this.stage.setSpec(this.spec, { resetView: true });
    this.stage.setTarget(this.challenge.target);
    this.stage.setGhost(this.ghostOn ? this.challenge.target : null);
    this.#score(false);
  }

  /** Called by the app when the editor changes the spec in learning mode. */
  onSpecChange(spec) {
    this.spec = spec;
    this.liveScore();
  }

  #renderChallenge() {
    const c = this.challenge;
    const idx = CHALLENGES.indexOf(c);
    const next = CHALLENGES[idx + 1];
    this.ghostOn = this.ghostOn ?? true;
    this.scoreEl = h('div', { class: 'score' },
      h('div', { class: 'score-bar' }, this.scoreFill = h('div', { class: 'score-fill' })),
      this.scoreText = h('p', { class: 'score-text', 'aria-live': 'polite' }));
    this.statusEl = h('p', { class: 'learn-status', role: 'status' });
    this.hintList = h('ul', { class: 'hints' });
    const saved = this.progress[c.id];

    clear(this.panel,
      h('nav', { class: 'learn-nav' },
        h('button', { type: 'button', class: 'btn small ghost', on: { click: () => this.onNavigate('#/learn') } }, '← All challenges'),
        next ? h('button', { type: 'button', class: 'btn small ghost', on: { click: () => this.onNavigate(`#/learn/${next.id}`) } }, 'Next →') : null),
      h('p', { class: 'eyebrow', text: `${c.level} · ${c.concept}` }),
      h('h2', { text: c.title }),
      c.lesson.map((p) => h('p', { class: 'lesson', text: p })),
      h('p', { class: 'goal' }, h('strong', { text: 'Goal: ' }), c.goal),
      this.scoreEl,
      this.statusEl,
      h('div', { class: 'learn-actions' },
        h('button', { type: 'button', class: 'btn primary', on: { click: () => this.#score(true) } }, 'Check my answer'),
        h('button', { type: 'button', class: 'btn ghost', on: { click: () => this.#hint() } }, 'Hint'),
        h('button', { type: 'button', class: 'btn ghost', on: { click: () => this.#loadSpec(c.starter) } }, 'Start over'),
        saved?.solution ? h('button', {
          type: 'button', class: 'btn ghost',
          on: { click: () => { try { this.#loadSpec(sanitizeSpec(saved.solution)); } catch { toast('That saved solution could not be loaded.'); } } },
        }, 'Load my solution') : null),
      h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', checked: this.ghostOn,
          on: { change: (e) => { this.ghostOn = e.target.checked; this.stage.setGhost(this.ghostOn ? c.target : null); } },
        }),
        c.target.kind === 'curve' ? ' Show the target behind my drawing' : ' Show the target overlay (curves only)'),
      this.hintList);
  }

  #hint() {
    const c = this.challenge;
    if (this.hintsShown >= c.hints.length) { toast('No more hints. You\'ve got this!'); return; }
    this.hintList.append(h('li', { text: c.hints[this.hintsShown++] }));
  }

  async #score(explicit) {
    const c = this.challenge;
    if (!c || !this.spec) return;
    const { score, detail } = scoreAttempt(this.spec, c.target);
    this.lastScore = score;
    const pass = score >= PASS_SCORE;
    this.scoreFill.style.width = `${score}%`;
    this.scoreFill.dataset.tone = pass ? 'pass' : score > 60 ? 'warm' : 'cold';
    this.scoreText.textContent = `Match: ${Math.round(score)}%${detail ? `. ${detail}` : ''}`;
    this.stage.setScore(`${Math.round(score)}%`, pass ? 'pass' : '');

    const prev = this.progress[c.id] || { completed: false, best_score: 0, attempts: 0 };
    const justGrown = pass && !prev.completed;
    if (!explicit && !justGrown) return;

    const next = {
      completed: prev.completed || pass,
      best_score: Math.max(prev.best_score || 0, score),
      attempts: (prev.attempts || 0) + (explicit ? 1 : 0),
      solution: pass ? cloneSpec(this.spec) : prev.solution || null,
    };
    this.progress[c.id] = { ...prev, ...next };
    if (justGrown) {
      this.statusEl.textContent = '✿ Grown! You matched the target.';
      this.panel.classList.remove('celebrate');
      void this.panel.offsetWidth;
      this.panel.classList.add('celebrate');
    } else if (explicit) {
      this.statusEl.textContent = pass ? 'That matches. Nicely done.' : `Not yet: ${detail || 'keep adjusting.'}`;
    }
    try {
      await saveProgress(c.id, next);
    } catch (e) {
      toast(`Your progress couldn't be saved: ${e.message}`, { tone: 'error' });
    }
  }

  #renderStatus() {
    const p = this.progress[this.challenge?.id];
    if (p?.completed && this.statusEl && !this.statusEl.textContent) this.statusEl.textContent = 'You already grew this one.';
  }
}
