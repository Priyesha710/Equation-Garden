// One storage interface, two homes:
//   - signed in: the Amplify backend (tables artworks, favorites, challenge_progress, all
//     protected by row level security so each user reaches only their own rows)
//   - guest: this browser's localStorage
// The public gallery always comes from the backend, which lets signed-out visitors read
// public artworks only.

import { backend, backendConfigured, getUser, dataErrorMessage } from './backend.js';
import { sanitizeSpec } from '../art/spec.js';

export const ARTWORK_COLS = 'id, owner_id, title, kind, spec, seed, is_public, author_name, remixed_from, thumbnail, created_at, updated_at';
export const PUBLIC_COLS = 'id, title, kind, spec, seed, is_public, author_name, remixed_from, thumbnail, created_at, updated_at';

const LS = { artworks: 'eg:artworks', progress: 'eg:progress', favorites: 'eg:favorites' };

class StoreError extends Error {}

function check({ data, error }) {
  if (error) throw new StoreError(dataErrorMessage(error));
  return data;
}

const readLS = (key, fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch { return fallback; }
};
const writeLS = (key, value) => localStorage.setItem(key, JSON.stringify(value));

/** Keep only rows whose spec still validates; never trust stored data blindly. */
export function cleanArtwork(row) {
  if (!row || typeof row !== 'object') return null;
  try {
    const spec = sanitizeSpec(row.spec);
    const thumb = typeof row.thumbnail === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(row.thumbnail)
      ? row.thumbnail : null;
    return {
      id: String(row.id),
      owner_id: row.owner_id ?? null,
      title: String(row.title || 'Untitled').slice(0, 80),
      kind: spec.kind,
      spec,
      seed: spec.seed,
      is_public: Boolean(row.is_public),
      author_name: row.author_name ? String(row.author_name).slice(0, 60) : null,
      remixed_from: row.remixed_from ?? null,
      thumbnail: thumb,
      created_at: row.created_at || null,
      updated_at: row.updated_at || null,
    };
  } catch {
    return null;
  }
}

const clean = (rows) => (rows || []).map(cleanArtwork).filter(Boolean);

function isRemote() {
  return backendConfigured && Boolean(getUser());
}

// ------------------------------------------------------------- artworks

export async function listMyArtworks() {
  if (!isRemote()) return clean(readLS(LS.artworks, []));
  const rows = check(await backend().from('artworks').select(ARTWORK_COLS)
    .eq('owner_id', getUser().id).order('updated_at', { ascending: false }).limit(200));
  return clean(rows);
}

/** Insert (no id) or update (id) an artwork. Returns the saved row. */
export async function saveArtwork({ id, title, spec, thumbnail, remixed_from = null, is_public }) {
  const now = new Date().toISOString();
  const fields = {
    title: String(title || 'Untitled').trim().slice(0, 80) || 'Untitled',
    kind: spec.kind,
    spec,
    seed: spec.seed,
    thumbnail: thumbnail || null,
    updated_at: now,
  };
  if (!isRemote()) {
    const all = readLS(LS.artworks, []);
    if (id) {
      const i = all.findIndex((r) => r.id === id);
      if (i >= 0) {
        all[i] = { ...all[i], ...fields };
        writeLS(LS.artworks, all);
        return cleanArtwork(all[i]);
      }
    }
    const row = { id: crypto.randomUUID(), ...fields, is_public: false, remixed_from, created_at: now };
    all.unshift(row);
    try {
      writeLS(LS.artworks, all);
    } catch {
      throw new StoreError('This browser\'s storage is full. Delete some artworks, or sign in to save to your account.');
    }
    return cleanArtwork(row);
  }
  const user = getUser();
  if (id) {
    const rows = check(await backend().from('artworks').update(fields).eq('id', id).select(ARTWORK_COLS));
    if (rows?.length) return cleanArtwork(rows[0]);
  }
  const insert = {
    ...fields,
    owner_id: user.id,
    author_name: (user.name || 'A gardener').slice(0, 60),
    remixed_from,
    is_public: Boolean(is_public),
  };
  const rows = check(await backend().from('artworks').insert(insert).select(ARTWORK_COLS));
  return cleanArtwork(rows[0]);
}

export async function deleteArtwork(id) {
  if (!isRemote()) {
    writeLS(LS.artworks, readLS(LS.artworks, []).filter((r) => r.id !== id));
    return;
  }
  check(await backend().from('artworks').delete().eq('id', id).select('id'));
}

export async function setArtworkPublic(id, isPublic) {
  if (!isRemote()) throw new StoreError('Sign in to share artworks in the public gallery.');
  const rows = check(await backend().from('artworks').update({ is_public: isPublic, updated_at: new Date().toISOString() })
    .eq('id', id).select(ARTWORK_COLS));
  return cleanArtwork(rows?.[0]);
}

// ------------------------------------------------------------- gallery

export async function listGallery({ before = null, limit = 24 } = {}) {
  if (!backendConfigured) return [];
  let q = backend().from('artworks').select(PUBLIC_COLS).eq('is_public', true)
    .order('created_at', { ascending: false }).limit(limit);
  if (before) q = q.lt('created_at', before);
  return clean(check(await q));
}

// ------------------------------------------------------------- favorites

/** Returns [{ artwork_id, artwork }] where artwork may be null if it went private. */
export async function listFavorites() {
  if (!isRemote()) {
    return readLS(LS.favorites, []).map((f) => ({ artwork_id: f.artwork_id, artwork: cleanArtwork(f.artwork) }));
  }
  const rows = check(await backend().from('favorites')
    .select(`artwork_id, created_at, artworks(${PUBLIC_COLS})`)
    .eq('owner_id', getUser().id).order('created_at', { ascending: false }).limit(200));
  return (rows || []).map((r) => ({ artwork_id: r.artwork_id, artwork: cleanArtwork(r.artworks) }));
}

export async function addFavorite(artwork) {
  if (!isRemote()) {
    const all = readLS(LS.favorites, []).filter((f) => f.artwork_id !== artwork.id);
    all.unshift({ artwork_id: artwork.id, artwork });
    writeLS(LS.favorites, all.slice(0, 200));
    return;
  }
  const { error } = await backend().from('favorites').insert({ owner_id: getUser().id, artwork_id: artwork.id });
  if (error && error.code !== 'WRITE_CONFLICT') throw new StoreError(dataErrorMessage(error));
}

export async function removeFavorite(artworkId) {
  if (!isRemote()) {
    writeLS(LS.favorites, readLS(LS.favorites, []).filter((f) => f.artwork_id !== artworkId));
    return;
  }
  check(await backend().from('favorites').delete().eq('owner_id', getUser().id).eq('artwork_id', artworkId).select('artwork_id'));
}

// ------------------------------------------------------- challenge progress

/** Returns { [challenge_id]: { completed, best_score, attempts, solution, completed_at } } */
export async function listProgress() {
  if (!isRemote()) return readLS(LS.progress, {});
  const rows = check(await backend().from('challenge_progress')
    .select('challenge_id, completed, best_score, attempts, solution, completed_at')
    .eq('owner_id', getUser().id));
  const out = {};
  for (const r of rows || []) out[r.challenge_id] = r;
  return out;
}

export async function saveProgress(challengeId, { completed, best_score, attempts, solution }) {
  const row = {
    completed: Boolean(completed),
    best_score: Math.max(0, Math.min(100, Number(best_score) || 0)),
    attempts: Math.max(0, Math.round(attempts) || 0),
    solution: solution || null,
    completed_at: completed ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  };
  if (!isRemote()) {
    const all = readLS(LS.progress, {});
    const prev = all[challengeId];
    if (prev?.completed_at && completed) row.completed_at = prev.completed_at;
    all[challengeId] = row;
    writeLS(LS.progress, all);
    return row;
  }
  const rows = check(await backend().from('challenge_progress')
    .upsert({ owner_id: getUser().id, challenge_id: challengeId, ...row }, { onConflict: 'owner_id,challenge_id' })
    .select('challenge_id, completed, best_score, attempts, solution, completed_at'));
  return rows?.[0] || row;
}

// --------------------------------------------- moving guest work into an account

export function guestDataCounts() {
  return {
    artworks: readLS(LS.artworks, []).length,
    progress: Object.keys(readLS(LS.progress, {})).length,
    favorites: readLS(LS.favorites, []).length,
  };
}

/** Copy this browser's guest artworks, progress and favorites into the signed-in account. */
export async function importGuestData() {
  if (!isRemote()) return { moved: 0 };
  let moved = 0;
  const failed = [];
  for (const row of [...readLS(LS.artworks, [])].reverse()) {
    const a = cleanArtwork(row);
    if (!a) continue;
    try {
      await saveArtwork({ title: a.title, spec: a.spec, thumbnail: a.thumbnail, remixed_from: null });
      moved++;
    } catch { failed.push(row); }
  }
  const remoteProgress = await listProgress();
  for (const [id, p] of Object.entries(readLS(LS.progress, {}))) {
    const r = remoteProgress[id];
    if (r && (r.completed || r.best_score >= p.best_score)) continue;
    try { await saveProgress(id, p); moved++; } catch { /* keep going */ }
  }
  for (const f of readLS(LS.favorites, [])) {
    try { await addFavorite({ id: f.artwork_id }); moved++; } catch { /* the artwork may be gone */ }
  }
  writeLS(LS.artworks, failed);
  if (!failed.length) {
    localStorage.removeItem(LS.artworks);
    localStorage.removeItem(LS.progress);
    localStorage.removeItem(LS.favorites);
  }
  return { moved, failed: failed.length };
}

export { StoreError };
