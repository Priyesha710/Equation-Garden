# Equation Garden

Learn math by growing generative art. Type a formula, drag a slider, and watch a fractal, a strange attractor or a Lissajous figure redraw in real time on the GPU. Work through self-paced challenges that teach one idea each, then export what you make as clean SVG or high-resolution PNG.

## What's inside

- **Studio**: three kinds of art from your own formulas, drawn with WebGL:
  - **Curves**: `x(t)`, `y(t)` for Lissajous figures, spirals, roses, harmonographs and spirographs
  - **Attractors**: iterated maps `(x, y) → (x′, y′)` such as the Clifford, de Jong, Svensson and Bedhead attractors
  - **Fractals**: escape-time sets such as Mandelbrot, Julia, Burning Ship and Multibrot, compiled into a fragment shader
  - Four parameters `a`–`d` with sliders, five palettes, pan and zoom (drag, wheel, arrow keys, `+`/`-`, `0` to fit), and optional axes
  - **Seeds**: a seed picks `a`–`d` inside each slider's range and the attractor's starting point, so the same seed always regrows the same piece. Saves store the formulas, parameters, view and seed, never pixels (plus a small thumbnail for the gallery).
  - **Share links**: the whole artwork, encoded in the URL
- **Learn**: nine challenges from "a circle is two waves" to complex squaring and chaos. Each has a lesson, a goal, hints, a target preview, a faint overlay of the target and a live match score. Scoring compares the math, not pixels: curves by point-set distance, fractals by which points stay bounded, attractors by density. A score of 90 or more grows the challenge.
- **Maker**: SVG export (vector paths for curves, run-length-merged color layers for attractors and fractals) and PNG export at sizes up to 4096 × 4096, with transparent backgrounds for curves and attractors. Each SVG carries its formulas and seed in `<desc>`.
- **Gallery**: share an artwork publicly from My garden. Anyone can browse the gallery, and signed-in users can favorite a piece or **Remix** it into their own copy.
- **Accounts**: email and password sign-in. Signed-in users' artworks, favorites and challenge progress live in the database. Guests can use everything except the gallery, with their work saved in their browser, and can move it into an account after signing up.

## The formula language

Formulas are parsed by a small recursive-descent parser (`src/math/parser.js`) into an AST of numbers, whitelisted variables, whitelisted functions and arithmetic. **Nothing a user types reaches `eval`, `new Function` or the shader as text.** The AST is compiled to JavaScript closures for the CPU and to GLSL built only from AST nodes for the GPU. Formulas are limited to 300 characters, 250 nodes and 40 levels of nesting. Specs loaded from the database or a link are re-validated (`sanitizeSpec`) before use.

| | |
|---|---|
| Operators | `+ - * / % ^` (also `**`), parentheses, implicit multiplication (`2x`, `3sin(t)`, `2pi`) |
| Functions | `sin cos tan asin acos atan(y[, x]) sinh cosh tanh abs sqrt exp log ln floor ceil round fract sign min max pow mod hypot clamp mix` |
| Constants | `pi tau e phi` |
| Variables | curves: `t a b c d`; attractors: `x y a b c d`; fractals: `x y u v a b c d` (`u, v` is the pixel) |

## Run it locally

You need Node.js 22.12 or later, the latest [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) (for `aws amplifygen3`) and, for the backend, [Docker Desktop](https://docs.docker.com/get-docker/) or Finch.

```bash
npm install
npm test                       # parser, art, challenge and scoring tests

# Full app: local database, sign-in and the dev server, together
aws amplifygen3 local run      # starts the stack, applies migrations/, starts Vite
```

`local run` sets `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` for the dev server, which `vite.config.js` inlines into the browser bundle. Without Docker you can still run the front end alone with `npm run dev`. It starts in **offline mode**: everything works except accounts and the gallery, and work is saved in the browser.

### Check the backend's security rules

`scripts/check-backend.mjs` signs up two throwaway users and checks every row level security rule through the Data API as each user and as a signed-out visitor. Run it only against the local stack or a `preview` deployment:

```bash
AMPLIFY_BACKEND_URL=<url> AMPLIFY_BACKEND_PUBLISHABLE_KEY=<key> \
CHECK_LOGIN_PASSWORD="$(openssl rand -base64 18)" node scripts/check-backend.mjs
```

Then delete the two `test user:` emails it prints: `aws amplifygen3 local backend user delete --email <email> --yes` locally, or `aws amplifygen3 backend user delete --env preview --email <email> --yes` on a deployment.

## Deploy to AWS Amplify

```bash
aws amplifygen3 deploy                  # the preview environment
aws amplifygen3 deploy -e production    # production, after checking preview
```

The first deploy creates the backend and its database, which can take a while. Every deploy applies `migrations/`, sends the sign-in settings in `amplify.jsonc` and builds the site with the backend's URL and publishable key set. Each environment has its own database and its own users.

## Data and security

All schema lives in `migrations/`. Each table enables row level security and defines its policies in the same migration:

| Table | Who can read | Who can write |
|---|---|---|
| `artworks` | The owner. Anyone (signed in or not) can read rows with `is_public = true`. | The owner only |
| `favorites` | The owner only | The owner, and only for artworks they can see |
| `challenge_progress` | The owner only | The owner only |

Signed-out visitors can read a public artwork's `id, title, kind, spec, seed, is_public, author_name, remixed_from, thumbnail, created_at, updated_at`, but not `owner_id`. Signed-in users can also read `owner_id` (an opaque account id) of public artworks. Email addresses are never stored in these tables. The display name chosen at sign-up is copied to `author_name` on artworks you create.

Other measures:

- **Validation in the database:** check constraints cap title, spec and thumbnail sizes, and allow only `data:image/(png|jpeg|webp)` thumbnails.
- **No HTML from user data:** the page never inserts user content as HTML; titles, names and formulas go in as text.
- **Content-Security-Policy:** the built `index.html` carries a CSP `<meta>` tag (`script-src 'self'`, `connect-src` limited to the site and its backend).
- **Keys:** the publishable key in the bundle grants only the `anon` role. Nothing in the browser can bypass row level security.

## Project layout

```
src/
  math/      parser.js (safe formula language), random.js (seeded PRNG)
  art/       spec.js (artwork format and validation), presets.js, palette.js, compute.js (CPU math)
  render/    renderer.js (WebGL: fractal shaders, attractor density maps, thick curves)
  learn/     challenges.js, score.js
  export/    exporters.js (SVG and PNG)
  data/      backend.js (Amplify client and auth), store.js (database and local storage)
  ui/        editor, stage, learn, maker, gallery, auth dialog
migrations/  the database schema with grants, RLS and policies
scripts/     check-backend.mjs
tests/       vitest suites
```

## License

[MIT](LICENSE)
