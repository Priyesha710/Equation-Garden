import { defineConfig } from 'vite';

// `aws amplifygen3 local run` and every Amplify deployment set these two variables for
// the dev server and the build. Both are safe in browser code: the publishable key only
// grants the `anon` role, and row level security protects every row.
const BACKEND_URL = process.env.AMPLIFY_BACKEND_URL ?? '';
const PUBLISHABLE_KEY = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '';

function backendOrigin() {
  try {
    return new URL(BACKEND_URL).origin;
  } catch {
    return '';
  }
}

// A Content-Security-Policy for the built site. amplify.jsonc has no headers setting,
// so it goes in a <meta> tag. connect-src must list the backend's origin.
function contentSecurityPolicy() {
  return {
    name: 'equation-garden-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const policy = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data: blob:",
        `connect-src 'self'${backendOrigin() ? ` ${backendOrigin()}` : ''}`,
        "font-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');
      return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n  <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  };
}

export default defineConfig({
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(BACKEND_URL),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(PUBLISHABLE_KEY),
  },
  plugins: [contentSecurityPolicy()],
  build: { target: 'es2022' },
  test: { environment: 'node' },
});
