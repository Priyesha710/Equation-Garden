import './style.css';
import { h, clear, toast, debounce, $ } from './ui/dom.js';
import { Editor } from './ui/editor.js';
import { Stage } from './ui/stage.js';
import { Learn } from './ui/learn.js';
import { Maker } from './ui/maker.js';
import { Gallery, Garden } from './ui/gallery.js';
import { AuthDialog } from './ui/auth.js';
import { PRESETS, presetById } from './art/presets.js';
import { CHALLENGES } from './learn/challenges.js';
import { sanitizeSpec, cloneSpec, encodeSpec, decodeSpec } from './art/spec.js';
import { saveArtwork } from './data/store.js';
import { backendConfigured, loadSession, onUserChange, getUser, signOut } from './data/backend.js';

// ------------------------------------------------------------------ state

const DRAFT_KEY = 'eg:draft';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY));
    if (d?.spec) {
      return {
        spec: sanitizeSpec(d.spec),
        title: String(d.title || 'Untitled').slice(0, 80),
        artworkId: typeof d.artworkId === 'string' ? d.artworkId : null,
        remixedFrom: typeof d.remixedFrom === 'string' && UUID_RE.test(d.remixedFrom) ? d.remixedFrom : null,
        presetId: typeof d.presetId === 'string' ? d.presetId : null,
      };
    }
  } catch { /* fall through to a preset */ }
  const p = presetById('clifford');
  return { spec: cloneSpec(p.spec), title: p.name, artworkId: null, remixedFrom: null, presetId: p.id };
}

const studio = loadDraft();
let route = null;

const saveDraft = debounce(() => {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(studio));
  } catch { /* storage full: drafts are best-effort */ }
}, 400);

// ------------------------------------------------------------------ layout

const sideStudio = $('#side-studio');
const sideLearn = $('#side-learn');
const sideMaker = $('#side-maker');
const editorRoot = h('div', { class: 'editor' });
const stage = new Stage($('#stage'));

const editor = new Editor(editorRoot, {
  onChange(spec, { interactive }) {
    if (route === 'learn' && learn.challenge) {
      learn.onSpecChange(spec);
      stage.setSpec(spec, { interactive });
      return;
    }
    studio.spec = { ...spec, view: studio.spec.view };
    studio.presetId = editor.presetId;
    stage.setSpec(studio.spec, { interactive });
    saveDraft();
  },
  onPreset(preset) {
    loadStudio({ spec: cloneSpec(preset.spec), title: preset.name, artworkId: null, remixedFrom: null, presetId: preset.id });
  },
});

stage.onViewChange = (view) => {
  if (route !== 'studio' && route !== 'maker') return;
  studio.spec.view = view ? { ...view } : null;
  saveDraft();
};

const learn = new Learn(sideLearn, { editor, stage, onNavigate: navigate });
const maker = new Maker(sideMaker, { getArtwork: () => ({ spec: currentStudioSpec(), title: studio.title }), stage });
const gallery = new Gallery($('#page'), { onRemix: remix, onNavigate: navigate });
const garden = new Garden($('#page'), {
  onOpen: (a) => { loadStudio({ spec: a.spec, title: a.title, artworkId: a.id, remixedFrom: a.remixed_from, presetId: null }); navigate('#/studio'); },
  onRemix: remix,
  onNavigate: navigate,
  onSignIn: () => auth.open('signin'),
  progressSummary: async () => ({ done: CHALLENGES.filter((c) => learn.progress[c.id]?.completed).length, total: CHALLENGES.length }),
});
const auth = new AuthDialog({
  onSignedIn: (user) => toast(`Welcome, ${user?.name || 'gardener'}! Your work now saves to your account.`),
});

// ------------------------------------------------------------------ studio

function currentStudioSpec() {
  const view = stage.view ? { ...stage.view } : null;
  return { ...studio.spec, view: studio.spec.kind === 'fractal' ? (view || studio.spec.view) : view };
}

function loadStudio(next) {
  Object.assign(studio, next);
  studio.spec = sanitizeSpec(next.spec);
  saveDraft();
  if (route === 'studio' || route === 'maker') showStudioSpec();
}

function showStudioSpec() {
  editor.setMode('studio');
  editor.setSpec(studio.spec, { presetId: studio.presetId });
  stage.setGhost(null);
  stage.setTarget(null);
  stage.setScore(null);
  stage.setSpec(studio.spec, { resetView: true });
  renderStudioHeader();
}

function remix(art) {
  loadStudio({
    spec: cloneSpec(art.spec),
    title: `Remix of ${art.title}`.slice(0, 80),
    artworkId: null,
    remixedFrom: UUID_RE.test(art.id) && getUser() ? art.id : null,
    presetId: null,
  });
  navigate('#/studio');
  toast('Opened a copy in the studio. Change anything, then Save.');
}

function renderStudioHeader() {
  const titleInput = h('input', {
    id: 'art-title', type: 'text', value: studio.title, maxlength: '80', class: 'title-input', 'aria-label': 'Artwork title',
    on: { input: (e) => { studio.title = e.target.value; saveDraft(); } },
  });
  const status = h('p', { class: 'muted small', role: 'status' },
    studio.artworkId ? 'Editing a saved artwork. Save to update it.' : studio.remixedFrom ? 'A remix. Save to keep your own copy.' : 'Not saved yet.');

  const save = async (asNew) => {
    const spec = currentStudioSpec();
    const title = studio.title.trim() || 'Untitled';
    try {
      const row = await saveArtwork({
        id: asNew ? null : studio.artworkId, title, spec, thumbnail: stage.thumbnail(), remixed_from: studio.remixedFrom,
      });
      studio.artworkId = row.id;
      studio.spec = row.spec;
      saveDraft();
      status.textContent = getUser() ? 'Saved to your account.' : 'Saved in this browser.';
      toast(getUser() ? 'Saved to your account. Share it from My garden.' : 'Saved in this browser. Sign in to keep it in your account.');
    } catch (e) {
      toast(e.message, { tone: 'error' });
    }
  };

  clear(sideStudio,
    h('div', { class: 'studio-head' },
      h('label', { for: 'art-title', class: 'visually-hidden', text: 'Title' }),
      titleInput,
      h('div', { class: 'studio-actions' },
        h('button', { type: 'button', class: 'btn primary', on: { click: () => save(false) } }, 'Save'),
        studio.artworkId ? h('button', { type: 'button', class: 'btn ghost', on: { click: () => save(true) } }, 'Save as new') : null,
        h('button', {
          type: 'button', class: 'btn ghost',
          on: {
            click: async () => {
              const url = `${location.origin}${location.pathname}#/art/${encodeSpec(currentStudioSpec())}`;
              try { await navigator.clipboard.writeText(url); toast('Link copied. Anyone with it can regrow this artwork.'); } catch { prompt('Copy this link:', url); }
            },
          },
        }, 'Copy link'),
        h('button', { type: 'button', class: 'btn ghost', on: { click: () => navigate('#/maker') } }, 'Export…')),
      status),
    editorRoot);
}

// ------------------------------------------------------------------ routing

function navigate(hash) {
  if (location.hash === hash) handleRoute();
  else location.hash = hash;
}

function handleRoute() {
  const parts = (location.hash || '#/studio').slice(2).split('/');
  let section = parts[0] || 'studio';
  const arg = parts.slice(1).join('/');

  let forceStudio = false;
  if (section === 'art' && arg) {
    forceStudio = true;
    try {
      const spec = decodeSpec(arg);
      Object.assign(studio, { spec, title: 'Shared artwork', artworkId: null, remixedFrom: null, presetId: null });
      saveDraft();
      toast('Loaded a shared artwork.');
    } catch {
      toast('That link doesn\'t hold a valid artwork.', { tone: 'error' });
    }
    history.replaceState(null, '', '#/studio');
    section = 'studio';
  }
  if (!['studio', 'learn', 'maker', 'gallery', 'garden'].includes(section)) section = 'studio';
  const prev = route;
  route = section;

  document.querySelectorAll('.nav a').forEach((a) => {
    if (a.dataset.route === section) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const workspace = section === 'studio' || section === 'learn' || section === 'maker';
  $('#workspace').hidden = !workspace;
  $('#page').hidden = workspace;
  sideStudio.hidden = section !== 'studio';
  sideLearn.hidden = section !== 'learn';
  sideMaker.hidden = section !== 'maker';
  document.title = `${{ studio: 'Studio', learn: 'Learn', maker: 'Maker', gallery: 'Gallery', garden: 'My garden' }[section]} · Equation Garden`;

  if (section === 'studio') {
    if (forceStudio || (prev !== 'studio' && prev !== 'maker')) showStudioSpec();
    else renderStudioHeader();
  } else if (section === 'maker') {
    if (prev !== 'studio' && prev !== 'maker') showStudioSpec();
    maker.render();
  } else if (section === 'learn') {
    if (arg) {
      learn.open(arg);
      sideLearn.append(editorRoot);
    } else {
      learn.renderList();
      stage.setSpec(studio.spec, { resetView: true });
    }
  } else if (section === 'gallery') {
    gallery.show();
  } else if (section === 'garden') {
    garden.show();
  }
  if (section === 'learn' && !arg) $('#side').scrollTop = 0;
}

window.addEventListener('hashchange', handleRoute);

// ------------------------------------------------------------------ account

function renderAccount(user) {
  const root = $('#account');
  if (!backendConfigured) {
    clear(root, h('span', { class: 'chip', title: 'Not connected to a backend: work is saved in this browser.', text: 'Offline mode' }));
    return;
  }
  if (!user) {
    clear(root, h('button', { type: 'button', class: 'btn small primary', on: { click: () => auth.open('signin') } }, 'Sign in'));
    return;
  }
  clear(root,
    h('span', { class: 'account-name', text: user.name || user.email }),
    h('button', {
      type: 'button', class: 'btn small ghost',
      on: { click: async () => { await signOut(); toast('Signed out. New work saves in this browser.'); } },
    }, 'Sign out'));
}

onUserChange((user) => {
  renderAccount(user);
  learn.refreshProgress();
  if (route === 'garden') garden.show();
  if (route === 'gallery') gallery.show();
});

// ------------------------------------------------------------------ start

renderAccount(null);
if (backendConfigured) {
  clear($('#account'), h('span', { class: 'muted small', text: 'Checking sign-in…' }));
  loadSession().catch(() => null).finally(() => renderAccount(getUser()));
}
learn.refreshProgress();
handleRoute();
if (!PRESETS.length) toast('No presets found.');
