// The public gallery (with Remix) and "My garden" (your artworks, favorites, progress).

import { h, clear, toast } from './dom.js';
import { backendConfigured, getUser } from '../data/backend.js';
import {
  listGallery, listMyArtworks, deleteArtwork, setArtworkPublic, listFavorites, addFavorite, removeFavorite,
  guestDataCounts, importGuestData,
} from '../data/store.js';
import { KINDS } from '../art/spec.js';

function card(art, actions) {
  return h('article', { class: 'card' },
    art.thumbnail
      ? h('img', { class: 'card-img', src: art.thumbnail, alt: `${art.title}, a ${KINDS[art.kind].label.toLowerCase()}`, loading: 'lazy', width: '360', height: '240' })
      : h('div', { class: 'card-img placeholder', 'aria-hidden': 'true', text: '∿' }),
    h('div', { class: 'card-body' },
      h('h3', { class: 'card-title', text: art.title }),
      h('p', { class: 'card-meta' },
        h('span', { class: `badge ${art.kind}`, text: KINDS[art.kind].label }),
        art.author_name ? ` by ${art.author_name}` : '',
        art.remixed_from ? ' · remix' : ''),
      h('code', { class: 'card-formula', text: `${art.spec.fx}  |  ${art.spec.fy}` }),
      h('div', { class: 'card-actions' }, actions)));
}

export class Gallery {
  constructor(panel, { onRemix, onNavigate }) {
    this.panel = panel;
    this.onRemix = onRemix;
    this.onNavigate = onNavigate;
    this.items = [];
    this.favIds = new Set();
  }

  async show() {
    this.items = [];
    clear(this.panel, h('p', { class: 'muted', text: 'Loading the gallery…' }));
    if (!backendConfigured) {
      clear(this.panel,
        h('h2', { text: 'Public gallery' }),
        h('p', { class: 'muted', text: 'The gallery needs the Equation Garden backend, which this copy of the app isn\'t connected to. Start it with "aws amplifygen3 local run", or open a deployed version.' }));
      return;
    }
    try {
      const [items, favs] = await Promise.all([listGallery(), listFavorites().catch(() => [])]);
      this.items = items;
      this.favIds = new Set(favs.map((f) => f.artwork_id));
    } catch (e) {
      clear(this.panel, h('h2', { text: 'Public gallery' }), h('p', { class: 'error', text: e.message }));
      return;
    }
    this.#render();
  }

  #render() {
    const grid = h('div', { class: 'cards' }, this.items.map((a) => this.#card(a)));
    const more = this.items.length && this.items.length % 24 === 0
      ? h('button', {
        type: 'button', class: 'btn ghost',
        on: {
          click: async () => {
            try {
              const next = await listGallery({ before: this.items[this.items.length - 1].created_at });
              this.items.push(...next);
              this.#render();
            } catch (e) { toast(e.message, { tone: 'error' }); }
          },
        },
      }, 'Load more') : null;
    clear(this.panel,
      h('div', { class: 'page-head' },
        h('h2', { text: 'Public gallery' }),
        h('p', { class: 'muted', text: 'Art other gardeners chose to share. Remix any piece to open a copy in the studio and make it your own.' })),
      this.items.length ? grid : h('p', { class: 'muted', text: 'Nothing here yet. Save an artwork, then share it from My garden to plant the first one.' }),
      more);
  }

  #card(art) {
    const fav = this.favIds.has(art.id);
    return card(art, [
      h('button', { type: 'button', class: 'btn small primary', on: { click: () => this.onRemix(art) } }, 'Remix'),
      h('button', {
        type: 'button', class: `btn small ghost fav${fav ? ' on' : ''}`, 'aria-pressed': String(fav),
        on: {
          click: async () => {
            try {
              if (this.favIds.has(art.id)) { await removeFavorite(art.id); this.favIds.delete(art.id); }
              else { await addFavorite(art); this.favIds.add(art.id); }
              this.#render();
            } catch (e) { toast(e.message, { tone: 'error' }); }
          },
        },
      }, fav ? '♥ Favorited' : '♡ Favorite'),
    ]);
  }
}

export class Garden {
  constructor(panel, { onOpen, onRemix, onNavigate, onSignIn, progressSummary }) {
    this.panel = panel;
    this.onOpen = onOpen;
    this.onRemix = onRemix;
    this.onNavigate = onNavigate;
    this.onSignIn = onSignIn;
    this.progressSummary = progressSummary;
  }

  async show() {
    clear(this.panel, h('p', { class: 'muted', text: 'Loading your garden…' }));
    let mine = [], favs = [];
    try {
      [mine, favs] = await Promise.all([listMyArtworks(), listFavorites()]);
    } catch (e) {
      clear(this.panel, h('h2', { text: 'My garden' }), h('p', { class: 'error', text: e.message }));
      return;
    }
    const user = getUser();
    const signedIn = Boolean(user);
    const banner = this.#banner(signedIn);
    const { done, total } = await this.progressSummary();

    clear(this.panel,
      h('div', { class: 'page-head' },
        h('h2', { text: signedIn ? `${user.name || 'My'}'s garden` : 'My garden' }),
        h('p', { class: 'muted', text: `${mine.length} artwork${mine.length === 1 ? '' : 's'} · ${favs.length} favorite${favs.length === 1 ? '' : 's'} · ${done} of ${total} challenges grown` })),
      banner,
      h('h3', { class: 'section-title', text: 'My artworks' }),
      mine.length
        ? h('div', { class: 'cards' }, mine.map((a) => card(a, this.#mineActions(a, signedIn))))
        : h('p', { class: 'muted', text: 'Nothing saved yet. Make something in the studio and press Save.' }),
      h('h3', { class: 'section-title', text: 'Favorites' }),
      favs.length
        ? h('div', { class: 'cards' }, favs.map((f) => (f.artwork
          ? card(f.artwork, [
            h('button', { type: 'button', class: 'btn small primary', on: { click: () => this.onRemix(f.artwork) } }, 'Remix'),
            h('button', { type: 'button', class: 'btn small ghost', on: { click: async () => { await removeFavorite(f.artwork_id).catch((e) => toast(e.message)); this.show(); } } }, 'Remove'),
          ])
          : h('article', { class: 'card gone' }, h('p', { class: 'muted', text: 'This artwork is no longer public.' }),
            h('button', { type: 'button', class: 'btn small ghost', on: { click: async () => { await removeFavorite(f.artwork_id).catch(() => {}); this.show(); } } }, 'Remove')))))
        : h('p', { class: 'muted', text: 'Favorite pieces in the gallery to keep them here.' }));
  }

  #banner(signedIn) {
    if (!signedIn) {
      if (!backendConfigured) return h('p', { class: 'notice', text: 'You\'re gardening offline: everything is saved in this browser.' });
      return h('div', { class: 'notice' },
        h('p', { text: 'You\'re gardening as a guest, so your work is saved in this browser only. Sign in to keep it in your account and share to the gallery.' }),
        h('button', { type: 'button', class: 'btn small primary', on: { click: () => this.onSignIn() } }, 'Sign in or create an account'));
    }
    const counts = guestDataCounts();
    const n = counts.artworks + counts.progress + counts.favorites;
    if (!n) return null;
    return h('div', { class: 'notice' },
      h('p', { text: `This browser has guest work from before you signed in: ${counts.artworks} artworks, ${counts.progress} challenge results and ${counts.favorites} favorites.` }),
      h('button', {
        type: 'button', class: 'btn small primary',
        on: {
          click: async (e) => {
            e.target.disabled = true;
            try {
              const r = await importGuestData();
              toast(r.failed ? `Moved ${r.moved} items. ${r.failed} artworks couldn't be moved.` : `Moved ${r.moved} items into your account.`);
            } catch (err) { toast(err.message, { tone: 'error' }); }
            this.show();
          },
        },
      }, 'Move it into my account'));
  }

  #mineActions(a, signedIn) {
    return [
      h('button', { type: 'button', class: 'btn small primary', on: { click: () => this.onOpen(a) } }, 'Open'),
      signedIn ? h('button', {
        type: 'button', class: 'btn small ghost', 'aria-pressed': String(a.is_public),
        title: a.is_public ? 'Anyone can see this in the public gallery' : 'Only you can see this',
        on: {
          click: async () => {
            try {
              await setArtworkPublic(a.id, !a.is_public);
              toast(a.is_public ? 'Removed from the public gallery.' : 'Shared in the public gallery.');
              this.show();
            } catch (e) { toast(e.message, { tone: 'error' }); }
          },
        },
      }, a.is_public ? 'Public ✓' : 'Share publicly') : null,
      h('button', {
        type: 'button', class: 'btn small ghost danger',
        on: {
          click: async () => {
            if (!confirm(`Delete "${a.title}"? This can't be undone.`)) return;
            try { await deleteArtwork(a.id); toast('Deleted.'); this.show(); } catch (e) { toast(e.message, { tone: 'error' }); }
          },
        },
      }, 'Delete'),
    ];
  }
}
