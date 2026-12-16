// Checks sign-up, sign-in and every row level security policy through the Data API,
// as two users and as a signed-out visitor. It creates two test users and prints their
// emails: delete them afterwards (see README). Run it only against the local stack or
// a preview deployment, never production:
//
//   AMPLIFY_BACKEND_URL=... AMPLIFY_BACKEND_PUBLISHABLE_KEY=... \
//   CHECK_LOGIN_PASSWORD="$(openssl rand -base64 18)" node scripts/check-backend.mjs

import { createClientFromEnv } from '@aws-amplifygen3/backend-client-js';

const password = process.env.CHECK_LOGIN_PASSWORD;
if (!password) throw new Error('Set CHECK_LOGIN_PASSWORD to a throwaway test password.');

const spec = { v: 1, kind: 'curve', fx: 'cos(t)', fy: 'sin(t)', params: { a: 0, b: 0, c: 0, d: 0 }, seed: 1 };
const results = [];
const check = (name, pass, info) => { results.push({ name, pass, info }); };

async function user(tag) {
  const backend = createClientFromEnv(); // in Node each client is its own session
  const email = `check-${tag}-${Date.now()}@example.com`;
  console.log('test user:', email);
  for (const r of [await backend.auth.signUp.email({ email, password, name: `Check ${tag}` }), await backend.auth.signIn.email({ email, password })]) {
    if (r.error) throw new Error(`${tag}: ${r.error.code} ${r.error.message}`);
  }
  const { data } = await backend.auth.getSession();
  return { backend, id: data.session.user.id };
}

const a = await user('a');
const b = await user('b');
const anon = createClientFromEnv();
const created = [];

try {
  // artworks: A creates one private and one public artwork
  // one row per insert, as the app does (a bulk insert sends null for keys a row leaves out)
  const insPriv = await a.backend.from('artworks')
    .insert({ owner_id: a.id, title: 'private piece', kind: 'curve', spec, seed: 1, is_public: false }).select('id');
  const insPub = await a.backend.from('artworks')
    .insert({ owner_id: a.id, title: 'public piece', kind: 'curve', spec, seed: 1, is_public: true, author_name: 'Check a' }).select('id');
  const insErr = insPriv.error || insPub.error;
  check('A inserts artworks', !insErr, insErr && `${insErr.code} ${insErr.message}`);
  const priv = insPriv.data?.[0];
  const pub = insPub.data?.[0];
  for (const r of [priv, pub]) if (r) created.push(r.id);
  if (!priv || !pub) throw new Error(`insert failed: ${JSON.stringify(insErr)}`);

  const aSees = await a.backend.from('artworks').select('id').in('id', created);
  check('A sees both own artworks', aSees.data?.length === 2);
  const bSees = await b.backend.from('artworks').select('id').in('id', created);
  check('B sees only the public one', bSees.data?.length === 1 && bSees.data[0].id === pub.id);
  const anonSees = await anon.from('artworks').select('id, title').in('id', created);
  check('signed-out sees only the public one', anonSees.data?.length === 1 && anonSees.data[0].id === pub.id, anonSees.error?.code);
  const anonOwner = await anon.from('artworks').select('owner_id').eq('id', pub.id);
  check('signed-out cannot read owner_id', Boolean(anonOwner.error), anonOwner.error?.code);

  const bUpdate = await b.backend.from('artworks').update({ title: 'hacked' }).eq('id', pub.id).select('id');
  check('B cannot edit A\'s artwork', (bUpdate.data?.length ?? 0) === 0);
  const bDelete = await b.backend.from('artworks').delete().eq('id', pub.id).select('id');
  check('B cannot delete A\'s artwork', (bDelete.data?.length ?? 0) === 0);
  const bSpoof = await b.backend.from('artworks').insert({ owner_id: a.id, title: 'spoof', kind: 'curve', spec, seed: 1 }).select('id');
  check('B cannot insert as A', Boolean(bSpoof.error), bSpoof.error?.code);
  const anonInsert = await anon.from('artworks').insert({ title: 'anon', kind: 'curve', spec, seed: 1 });
  check('signed-out cannot insert', Boolean(anonInsert.error), anonInsert.error?.code);
  const badThumb = await a.backend.from('artworks').insert({ owner_id: a.id, title: 'x', kind: 'curve', spec, seed: 1, thumbnail: 'javascript:alert(1)' }).select('id');
  check('thumbnails must be image data URLs', Boolean(badThumb.error), badThumb.error?.code);

  // favorites: B can favorite the public piece, not the private one
  const favPub = await b.backend.from('favorites').insert({ owner_id: b.id, artwork_id: pub.id }).select('artwork_id');
  check('B favorites a public artwork', !favPub.error, favPub.error?.code);
  const favPriv = await b.backend.from('favorites').insert({ owner_id: b.id, artwork_id: priv.id }).select('artwork_id');
  check('B cannot favorite a private artwork', Boolean(favPriv.error), favPriv.error?.code);
  const aFavs = await a.backend.from('favorites').select('artwork_id');
  check('A cannot see B\'s favorites', aFavs.data?.length === 0);
  const embed = await b.backend.from('favorites').select('artwork_id, artworks(id, title)').eq('artwork_id', pub.id);
  check('favorites embed their artwork', embed.data?.[0]?.artworks?.title === 'public piece', embed.error?.code);

  // challenge progress: upsert, then B can't see it
  const up1 = await a.backend.from('challenge_progress').upsert({ owner_id: a.id, challenge_id: 'circle-waves', best_score: 50, attempts: 1 }, { onConflict: 'owner_id,challenge_id' }).select('best_score');
  const up2 = await a.backend.from('challenge_progress').upsert({ owner_id: a.id, challenge_id: 'circle-waves', best_score: 97, attempts: 2, completed: true }, { onConflict: 'owner_id,challenge_id' }).select('best_score, completed');
  check('A upserts progress', !up1.error && !up2.error && up2.data?.[0]?.completed === true, up1.error?.code || up2.error?.code);
  const bProg = await b.backend.from('challenge_progress').select('challenge_id');
  check('B cannot see A\'s progress', bProg.data?.length === 0);
  const anonProg = await anon.from('challenge_progress').select('challenge_id');
  check('signed-out cannot read progress', Boolean(anonProg.error) || anonProg.data?.length === 0, anonProg.error?.code);
} catch (e) {
  check('script ran to the end', false, e.message);
} finally {
  // remove the test rows by key, pass or fail (favorites and progress go with the users)
  for (const id of created) await a.backend.from('artworks').delete().eq('id', id);
  await a.backend.from('challenge_progress').delete().eq('owner_id', a.id).eq('challenge_id', 'circle-waves');
}

for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.info ? `  (${r.info})` : ''}`);
const failed = results.filter((r) => !r.pass).length;
console.log(failed ? `${failed} checks failed` : 'OK');
process.exitCode = failed ? 1 : 0;
