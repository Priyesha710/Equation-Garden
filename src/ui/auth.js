// Email and password sign-in, in a dialog.

import { h, clear } from './dom.js';
import { signIn, signUp } from '../data/backend.js';

export class AuthDialog {
  constructor({ onSignedIn }) {
    this.onSignedIn = onSignedIn;
    this.mode = 'signin';
    this.dialog = h('dialog', { class: 'auth-dialog', 'aria-labelledby': 'auth-title' });
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });
    document.body.append(this.dialog);
  }

  open(mode = 'signin') {
    this.mode = mode;
    this.#render();
    this.dialog.showModal();
    this.dialog.querySelector('input')?.focus();
  }

  #render() {
    const signup = this.mode === 'signup';
    const error = h('p', { class: 'error', role: 'alert' });
    const submit = h('button', { type: 'submit', class: 'btn primary wide' }, signup ? 'Create account' : 'Sign in');
    const field = (label, attrs) => h('label', { class: 'field' }, h('span', { text: label }), h('input', { required: true, ...attrs }));
    const form = h('form', {
      on: {
        submit: async (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const email = String(fd.get('email') || '').trim();
          const password = String(fd.get('password') || '');
          const name = String(fd.get('name') || '').trim();
          if (signup && password.length < 8) { error.textContent = 'Use a password of at least 8 characters.'; return; }
          submit.disabled = true;
          error.textContent = '';
          const r = signup ? await signUp({ name, email, password }) : await signIn({ email, password });
          submit.disabled = false;
          if (r.error) { error.textContent = r.error; return; }
          if (r.needsVerification) {
            clear(this.dialog,
              h('h2', { id: 'auth-title', text: 'Check your email' }),
              h('p', { text: `We sent a link to ${email}. Open it, then sign in.` }),
              h('button', { type: 'button', class: 'btn primary', on: { click: () => this.open('signin') } }, 'Back to sign in'));
            return;
          }
          this.dialog.close();
          this.onSignedIn?.(r.user);
        },
      },
    },
    signup ? field('Display name (shown on artworks you share)', { name: 'name', type: 'text', autocomplete: 'nickname', maxlength: '60' }) : null,
    field('Email', { name: 'email', type: 'email', autocomplete: 'email' }),
    field('Password', { name: 'password', type: 'password', autocomplete: signup ? 'new-password' : 'current-password', minlength: signup ? '8' : null }),
    error,
    submit);

    clear(this.dialog,
      h('div', { class: 'auth-head' },
        h('h2', { id: 'auth-title', text: signup ? 'Create your garden' : 'Welcome back' }),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', on: { click: () => this.dialog.close() } }, '×')),
      h('p', { class: 'muted small', text: 'Your artworks, favorites and challenge progress are saved to your account. Only you can see them unless you share an artwork.' }),
      form,
      h('p', { class: 'small' },
        signup ? 'Already have an account? ' : 'New here? ',
        h('button', { type: 'button', class: 'link', on: { click: () => this.open(signup ? 'signin' : 'signup') } }, signup ? 'Sign in' : 'Create an account')));
  }
}
