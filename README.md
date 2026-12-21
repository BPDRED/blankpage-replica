# Page (blankpage-replica)

Your personal notes app, modelled on [blank.page](https://blank.page), with Apple Notes-style folders and every blank.page paid feature included. Not a commercial product.

One codebase runs as:

- **Web app** (installable PWA, works offline)
- **Android app** (Capacitor, bundles the web app)
- **macOS and Windows apps** (Tauri 2, bundle the web app)

Every device keeps all pages locally and works with no internet. When it's back online it syncs. If the same part of a page was changed on two devices, both versions are kept and the page is highlighted until you choose.

## What's inside

| Folder | What it is |
|---|---|
| `packages/core` | Data model, three-way merge, sync engine (client and server rules), search, page encryption. Fully tested. |
| `apps/web` | The app: React + TipTap editor (Markdown underneath), IndexedDB storage, PWA. |
| `apps/api` | Sync server: Hono on Cloudflare Workers with D1 (database) and R2 (files). Also runs on your own computer with SQLite. |
| `apps/android` | Capacitor Android project. |
| `apps/desktop` | Tauri 2 project for macOS and Windows. |
| `research/blank-page` | The blank.page research, screenshots and build checklist. |
| `docs/` | Setup guides and the feature status. |

## Try it on your computer

Needs Node 20+.

```sh
npm install
npm run dev            # the app at http://localhost:5173 (pages stay in your browser)
```

To try sync between two browsers or devices on your network, start the local sync server in a second terminal and put `http://localhost:8787` in **⚙ Sync and data** in the app:

```sh
npm run local -w apps/api
```

More in [docs/RUN-LOCALLY.md](docs/RUN-LOCALLY.md).

## Tests

```sh
npm test               # sync engine, API and app unit tests
npm run typecheck
npm run build && npm run e2e   # real-browser test with two devices (see apps/web/e2e/run.mjs)
```

## Builds

- **Android APK, macOS .dmg, Windows .msi/.exe:** built by the **Apps** workflow on pull requests, from the Actions tab, or on a tag like `v0.1.0` (draft Release). See [docs/APPS.md](docs/APPS.md).
- **Cloudflare (web app, sync server, database, files):** prepared but not connected. See [docs/SETUP-CLOUDFLARE.md](docs/SETUP-CLOUDFLARE.md).

## Status

What's done and what's left, item by item: [docs/STATUS.md](docs/STATUS.md).
