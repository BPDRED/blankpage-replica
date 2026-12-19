# Build checklist: our own blank.page-style notes app

Personal, non-commercial app. Everything blank.page sells in "Believer" is included for free, plus Apple Notes-style folders.

**Targets:** web app (GitHub → Cloudflare Pages, own or new domain), Android app, macOS app, Windows app. The desktop and Android apps load the same web app, work fully offline, and sync when the connection is back. Any page with a sync conflict is highlighted.

## Recommended stack (suggestion, open to change)

| Part | Choice | Why |
|---|---|---|
| Web front end | React + TypeScript + Vite | Fast, simple, runs everywhere |
| Editor | TipTap (ProseMirror) with Markdown in/out | WYSIWYG with live Markdown shortcuts, like blank.page |
| Local database | IndexedDB via Dexie | Every device keeps all pages offline |
| Offline web | PWA service worker (Workbox) | Web app opens with no internet |
| API | Cloudflare Workers (Hono) | Same platform as Pages, free tier is enough |
| Cloud database | Cloudflare D1 (SQLite) | Pages, folders, versions, sync log |
| Files | Cloudflare R2 | Images and attachments |
| Login | Cloudflare Access (email one-time code) | Personal app, no password code to write |
| Android | Capacitor | Wraps the built web app, works offline, Play-ready APK |
| macOS + Windows | Tauri 2 | Small installers, bundles the web app so it runs offline |

## Phase 0: repo and deploy
- [ ] Monorepo layout: `apps/web`, `apps/api`, `apps/android`, `apps/desktop`, `packages/core` (sync + data model), `research/`
- [ ] Connect the GitHub repo to Cloudflare Pages (build `apps/web`)
- [ ] Add the custom domain in Cloudflare (personal or new domain)
- [ ] Create the D1 database and R2 bucket; bind them to the Worker
- [ ] Protect the app and API with Cloudflare Access (only your email)
- [ ] Preview deploys for each branch

## Phase 1: core editor (blank.page parity, free features)
- [ ] One clean writing column, auto-saving on every keystroke (debounced)
- [ ] First line becomes the page title; auto-title when there is none
- [ ] Markdown shortcuts: `#`, `##`, `###`, `-`, `1.`, `>`, `---`, `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``
- [ ] Underline, links (Ctrl+Shift+U, paste URL over selection), dividers
- [ ] Slash menu: Dictate, H1–H3, bulleted list, numbered list, quote, link, image, divider (+ checklist, table, code block)
- [ ] Emoji picker on `:`
- [ ] Markdown mode toggle (raw symbols view)
- [ ] Preview mode (Ctrl+P)
- [ ] Formatting toolbar (optional, toggle)
- [ ] Spellcheck toggle
- [ ] Word and character counter, per-page word goal with progress bar
- [ ] Focus mode (Ctrl+.), full screen, header that fades while typing
- [ ] Theme System/Light/Dark; typeface Sans/Serif/Mono; text size Small/Regular/Large
- [ ] Keyboard shortcuts panel (Ctrl+Shift+K) where every row runs its action
- [ ] Same shortcut set as blank.page (see README), Cmd on Mac

## Phase 2: pages, folders and search (Apple Notes features added)
- [ ] Sidebar: New page, Pinned section, page list sorted by last edited
- [ ] **Folders and subfolders** (create, rename, delete, nest, drag pages in and out)
- [ ] "All pages" view, per-folder view, page count per folder
- [ ] Move to folder from the page menu
- [ ] Pin / unpin, drag to reorder pins
- [ ] Page menu: Pin, Rename, Move, History, Download, Duplicate, Delete
- [ ] **Recently Deleted** folder (keep 30 days, restore or delete forever)
- [ ] **Checklists** with tick boxes that work in the editor (blank.page only renders them in preview)
- [ ] **Tables**
- [ ] **Tags** (`#tag`) and **Smart Folders** (saved filters by tag, date, folder)
- [ ] **Locked pages** (password or device unlock, encrypted content)
- [ ] Sort options per folder (edited, created, title)
- [ ] Search (Ctrl+K): instant full text across titles and content, snippets, grouped "This page / Other pages", filter by folder or tag
- [ ] Arrow-key navigation, multi-select and bulk delete/move in the sidebar
- [ ] Links between pages

## Phase 3: blank.page paid features (all included)
- [ ] Images: paste, drag and drop, upload to R2, shown offline from local cache
- [ ] File attachments (Apple Notes style)
- [ ] Unlimited pages
- [ ] Sync across devices (Phase 5)
- [ ] Voice dictation (Ctrl+D) with no time cap: Web Speech API on web, native speech on Android/desktop, or a Whisper API option
- [ ] Public share links (read-only page, copy as Markdown/plain text, download .md, page snapshot preview), with your own handle
- [ ] Desktop app features (Phase 6)

## Phase 4: history and export
- [ ] Version history panel: Today / Yesterday / date groups, +/− words, rendered preview, "Keep this version", Undo
- [ ] Download a page as Markdown, Plain text, PDF, Word (.docx)
- [ ] Export all pages (zip of Markdown, folders kept as directories)
- [ ] Import Markdown/text files (drag and drop)
- [ ] Optional: send to Google Docs, small CLI for the API
- [ ] Optional: AI proofread / rewrite (Ctrl+J) using the Claude API

## Phase 5: offline-first sync and conflict highlighting (the core of the plan)
- [ ] Data model: `pages(id, folder_id, title, body_md, rev, updated_at, deleted_at, pinned, locked)`, `folders(id, parent_id, name, rev)`, `page_versions(page_id, rev, body_md, created_at, device_id)`, `sync_log`
- [ ] Every write goes to IndexedDB first, then into an outbox queue
- [ ] When online: push the outbox with each page's `base_rev`; pull changes since the last sync cursor
- [ ] Server accepts a change only if `base_rev` equals the current `rev`, then bumps `rev`
- [ ] If `base_rev` is older: server returns the newer copy; client keeps **both** versions and marks the page **conflicted** (never overwrites silently)
- [ ] Conflicted pages get a visible badge in the sidebar and a banner on the page
- [ ] Conflict view: side-by-side or inline diff with the changed lines highlighted; buttons Keep mine / Keep theirs / Keep both / merge by hand
- [ ] Auto-merge when the two edits touch different paragraphs (3-way merge against the common base); only real overlaps become conflicts
- [ ] Folders, renames, moves and deletes sync with the same rev rule
- [ ] Sync status indicator (synced, syncing, offline, conflicts: N)
- [ ] Background sync on reconnect, on app focus and every few minutes
- [ ] Tests: two devices offline editing the same page, delete vs edit, folder move vs edit, clock skew

## Phase 6: apps
**Android (Capacitor)**
- [ ] Bundle the built web app inside the APK so it opens offline
- [ ] Same IndexedDB/SQLite storage and sync code
- [ ] Share-to-app (receive text/links/images from other apps), home-screen quick note shortcut
- [ ] Native speech for dictation, back button handling, keyboard-safe layout
- [ ] Signed APK/AAB; install directly or through Play (internal track)

**macOS and Windows (Tauri 2)**
- [ ] Bundle the built web app; launches and works with no internet
- [ ] Global quick-capture shortcut (like ⌥⌘N) to open a fresh page from anywhere
- [ ] Multiple windows, find in page, native menu with formatting commands, right-click menu
- [ ] Remember window size and position; Dock/taskbar menu with recent pages
- [ ] Tray/menu bar icon (optional), start at login (optional)
- [ ] Auto-update from GitHub Releases; signed builds (.dmg, .msi/.exe)

## Phase 7: polish
- [ ] Look and feel close to blank.page: light grey background, IBM Plex Sans, black primary buttons, soft cards, right-side panels
- [ ] Phone layout with the sidebar as a drawer
- [ ] Backups: nightly D1 export to R2
- [ ] Data recovery tool for a corrupted local database (blank.page needed one)
