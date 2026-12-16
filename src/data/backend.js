// The Amplify Gen 3 backend client. The URL and publishable key are inlined at build
// time by vite.config.js from AMPLIFY_BACKEND_URL / AMPLIFY_BACKEND_PUBLISHABLE_KEY,
// which `aws amplifygen3 local run` and every Amplify deployment set. The publishable
// key only grants the `anon` role (or the signed-in user's); row level security in
// migrations/ protects every row.

import { createClient } from '@aws-amplifygen3/backend-client-js';

const URL = import.meta.env.AMPLIFY_BACKEND_URL || '';
const KEY = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY || '';

export const backendConfigured = Boolean(URL && KEY);

let client;
export function backend() {
  if (!backendConfigured) return null;
  if (!client) client = createClient(URL, KEY);
  return client;
}

const AUTH_MESSAGES = {
  INVALID_EMAIL_OR_PASSWORD: 'That email and password don\'t match an account.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account with that email already exists. Try signing in.',
  PASSWORD_TOO_SHORT: 'Use a password of at least 8 characters.',
  PASSWORD_TOO_LONG: 'That password is too long.',
  INVALID_EMAIL: 'That doesn\'t look like an email address.',
  EMAIL_NOT_VERIFIED: 'Check your inbox to verify your email, then sign in.',
  over_request_rate_limit: 'Too many attempts. Wait a minute and try again.',
};

export function authErrorMessage(error) {
  if (!error) return null;
  if (error.status === 0) return 'Can\'t reach the garden\'s server. Check your connection and try again.';
  return AUTH_MESSAGES[error.code] || 'Something went wrong. Please try again.';
}

export function dataErrorMessage(error) {
  if (!error) return null;
  if (error.code === 'DB_UNAVAILABLE') return 'The database is restarting. Try again in a moment.';
  if (error.code === 'WRITE_CONFLICT') return 'That change wasn\'t allowed.';
  if (error.code === '42501') return 'You need to be signed in to do that.';
  if (error.code === '23514') return 'That artwork has a value the garden can\'t store (a title or formula may be too long).';
  return 'Something went wrong talking to the server. Please try again.';
}

// ------------------------------------------------------------------- auth

let currentUser = null;
const listeners = new Set();

export function onUserChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setUser(user) {
  currentUser = user ? { id: user.id, email: user.email || '', name: user.name || '' } : null;
  listeners.forEach((fn) => fn(currentUser));
}

export function getUser() {
  return currentUser;
}

export async function loadSession() {
  const b = backend();
  if (!b) return null;
  const { data, error } = await b.auth.getSession();
  if (error) { setUser(null); return null; }
  setUser(data?.session?.user || null);
  return currentUser;
}

export async function signUp({ name, email, password }) {
  const { data, error } = await backend().auth.signUp.email({ name, email, password });
  if (error) return { error: authErrorMessage(error) };
  if (!data?.session) return { needsVerification: true };
  setUser(data.session.user || data.user);
  if (!currentUser) await loadSession();
  return { user: currentUser };
}

export async function signIn({ email, password }) {
  const { error } = await backend().auth.signIn.email({ email, password });
  if (error) return { error: authErrorMessage(error) };
  await loadSession();
  return { user: currentUser };
}

export async function signOut() {
  await backend().auth.signOut();
  setUser(null);
}
