# Destroyer

Destroyer is a production-shaped Askr operations application. It exercises SSR, protected APIs,
actions, cookie authentication, SQLite migrations, live operational queries, themed product flows,
and route-lifecycle behavior as one deployable consumer—not as a component gallery.

## Runtime shape

- `src/pages` and `src/features` own product routes, query models, and presentation.
- `src/server/config.ts` validates the host, port, database path, JWT key, key ID, and environment
  once at startup.
- `src/server/database.ts` applies idempotent SQLite migrations and deterministic seed input while
  preserving existing operator accounts and support records.
- `src/server/repositories.ts` exposes typed account, settings, operations, support, invoice,
  health, and lifecycle boundaries. Route and action handlers never receive raw database access.
- `src/server/api.ts` declares protected settings, activity, summary, cursor-paged logs, metrics,
  and invoice APIs plus the public, persisted, rate-limited contact endpoint.
- `server.ts` is the production Node entry point.

Local development stores data in `.data/destroyer.sqlite` by default. Browser tests use an isolated
in-memory database. Set `DESTROYER_DB_PATH` to retain data elsewhere. Production startup also
requires `DESTROYER_JWT_PRIVATE_KEY` containing an RSA private JWK; `DESTROYER_JWT_KID`, `HOST`, and
`PORT` are configurable.

Contact and authentication rate limits use the TCP peer address authenticated by `@askrjs/node`.
Client-supplied `X-Forwarded-For` and `x-askr-client-address` values are never trusted; the Node
adapter overwrites its reserved header from the socket. A deployment behind a reverse proxy is
therefore limited by the proxy peer unless a separate, explicit trusted-proxy boundary is added.
Do not enable original-client forwarding by reading `X-Forwarded-For` directly in application code.

## Askr packages

Destroyer installs ranged releases from the npm registry for `@askrjs/askr`, auth, charts, lucide,
node, schema, server, themes, UI, and the Vite integration. It has no sibling aliases, `file:`
dependencies, local package declarations, or consumer-owned compatibility wrappers.

## WebMCP profile experiment

This checkout uses a local Askr preview for the existing `/settings` profile workflow.
Install Destroyer's locked dependencies in the experiment checkout, then overlay the locally
packed Askr package. Keep the registry installation in the temporary directory for comparison.

```sh
npm ci
preview_dir=$(mktemp -d)
npm --prefix ../askr run build
npm pack ../askr --ignore-scripts --pack-destination "$preview_dir"
mv node_modules/@askrjs/askr "$preview_dir/registry-askr"
mkdir node_modules/@askrjs/askr
tar -xzf "$preview_dir/askrjs-askr-0.5.2.tgz" -C node_modules/@askrjs/askr --strip-components=1
npm run check
npx playwright test tests/browser/webmcp-profile.spec.ts
```

For a manual run, enable WebMCP for testing at `chrome://flags/#enable-webmcp-testing`, relaunch
Chrome, and start the built app against an in-memory database. Create a test account, open
`/settings`, and use **Application → WebMCP** in DevTools.
Invoke `read_profile_settings` to read the saved name and visibility. Invoke `edit_profile` with
`{"displayName":"Reviewed name","profileVisibility":"private"}`, then review the prefilled
form and select **Save profile**. A one-character name exercises server validation. Navigating away
removes both tools.

The browser tests use `webMcpBrowser` from `@askrjs/askr/testing` to inspect the form's advertised
parameters and confirm which controls are hidden. The same helper invokes the tools and waits
for the reviewed save result.

```sh
HOST=127.0.0.1 PORT=4195 DESTROYER_DB_PATH=:memory: NODE_ENV=test npm run preview
```

Use `npm run dev -- --force` for a dev run after replacing the packed Askr dependency at the same
version. This refreshes Vite's dependency cache.

- **Themed select.** Chromium omitted the original custom select's hidden field from discovery.
  The themed `NativeSelect` gives the browser a real choice to discover and keeps the field
  editable with JavaScript disabled.
- **Client-enhanced submission.** Adding the form attributes enabled prefill and review. The
  existing submit handler saved to SQLite, but Chromium reported `OperationError` because the
  handler canceled native submission without providing `respondWith()`. `webMcpSubmit` forwards
  the explicit save result or display-name validation error from the same action promise.
- **Submission before hydration.** With JavaScript disabled, the existing native POST failed with
  422 because the optimistic version was supplied only by the client handler. The hidden version
  restores native POST. The form also preserves submitted visibility when redisplayed after a 422. Action identity, CSRF, and the version stay out of discovery.

## Commands

```sh
npm install
npm run dev
npm run check
npm run test:production
npm run test:browser
npm run test:journey
npm run test:heap
npm run acceptance
npm run preview
```

`check` runs lint, typecheck, unit tests, and one production build. Production-artifact and browser
tests consume that build; unit tests explicitly exclude `dist`. The responsiveness lane retains its
five route cycles, while the heap lane retains two warmups plus ten measured cycles and its existing
long-task, DOM-host, slope, growth, and retention limits.

CI runs format, static checks, unit tests, builds, and production-artifact tests on Linux, macOS, and
Windows. A separate Linux job runs deterministic browser product flows. Responsiveness and heap
measurements remain explicit local lanes because their sub-100ms thresholds require a controlled
host rather than shared-runner timing.
