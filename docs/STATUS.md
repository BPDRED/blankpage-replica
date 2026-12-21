# Status against the build checklist

✅ done and tested · 🟡 done, needs your account or a device to try · ⏳ waits for you · ➖ not done (optional or later)

Tests: 36 sync-engine tests, 10 API tests, 10 app tests, and a real-browser run with 38 checks (two devices syncing, offline edits, conflicts, phone layout). The desktop app builds in release mode on Linux; the Android and desktop installers are built by the Apps workflow.

## Phase 0: repo and deploy
- ✅ Monorepo: `apps/web`, `apps/api`, `apps/android`, `apps/desktop`, `packages/core`, `research/`
- ⏳ Connect the repo to Cloudflare Pages — steps in [SETUP-CLOUDFLARE.md](SETUP-CLOUDFLARE.md)
- ⏳ Custom domain
- ⏳ Create D1 and R2 and bind them — `wrangler.toml` and the migration are ready
- ⏳ Cloudflare Access for the web app — steps ready; the API is protected by its own token
- ⏳ Preview deploys per branch (automatic once Pages is connected)

## Phase 1: core editor
- ✅ One writing column, saves on every keystroke (debounced), offline
- ✅ First line is the title
- ✅ Markdown shortcuts as you type: `#` `##` `###` `-` `1.` `>` `---` `**bold**` `*italic*` `~~strike~~` `` `code` ``
- ✅ Underline, links (Ctrl+Shift+U, paste a URL over selected text), dividers
- ✅ Slash menu: Dictate, H1–H3, bulleted, numbered, checklist, quote, code block, table, link, link to page, image, attachment, divider
- ✅ Emoji picker on `:`
- ✅ Markdown mode (raw symbols)
- ✅ Preview (Ctrl+P)
- ✅ Formatting toolbar (toggle)
- ✅ Spellcheck toggle
- ✅ Word and character counter, per-page word goal with progress bar
- ✅ Focus mode (Ctrl+.), full screen, header fades while typing
- ✅ Theme System/Light/Dark, typeface Sans/Serif/Mono, text size Small/Regular/Large
- ✅ Shortcuts panel (Ctrl+Shift+K) where each row runs its action
- ✅ blank.page shortcut set, Cmd on Mac

## Phase 2: pages, folders, search
- ✅ Sidebar: New page, Pinned, list by last edited
- ✅ Folders and subfolders: create, rename, delete, nest, drag pages and folders
- ✅ All pages, per-folder view, page counts
- ✅ Move to folder from the page menu
- ✅ Pin/unpin, drag to reorder pins
- ✅ Page menu: Pin, Rename, Move to, History, Download, Duplicate, Lock, Share, Delete
- ✅ Recently Deleted (30 days, restore or delete forever)
- ✅ Checklists you can tick in the editor
- ✅ Tables
- ✅ Tags (`#tag`) and Smart Folders (tags, folder, edited within, text)
- ✅ Locked pages (password, AES-GCM encrypted on the device and on the server)
- ✅ Sort per folder (edited, created, title)
- ✅ Search (Ctrl+K): instant full text, snippets with highlights, "This page / Other pages", filter by folder or tag
- ✅ Arrow keys, Shift/Ctrl multi-select, bulk move and delete
- ✅ Links between pages

## Phase 3: blank.page paid features
- ✅ Images: paste, drag and drop, kept on the device, uploaded to the sync server, shown offline
- ✅ File attachments
- ✅ Unlimited pages
- ✅ Sync across devices (Phase 5)
- 🟡 Dictation with no time limit: browser speech recognition on the web, native on Android (try it on your phone); desktop uses the system dictation
- 🟡 Public share links with your @handle, copy as Markdown or text, download .md (works with the local server; goes live with Cloudflare)
- ✅ Desktop app features (Phase 6)

## Phase 4: history and export
- ✅ Version history: Today / Yesterday / dates, +/− words, preview, Keep this version, Undo
- ✅ Download a page as Markdown, plain text, PDF (print dialog), Word (.docx)
- ✅ Export all pages (.zip, folders as directories, images included)
- ✅ Import Markdown/text files (button or drag onto the list)
- ➖ Send to Google Docs, command-line tool (optional)
- ➖ AI proofread (optional; needs a Claude API key, can be added later)

## Phase 5: offline-first sync and conflicts
- ✅ Data model: pages, folders, smart folders with `rev`; server versions; change log ordered by `seq`
- ✅ Every write goes to IndexedDB first, then the outbox
- ✅ Push with `base_rev`, pull since the last cursor
- ✅ Server accepts only when `base_rev` equals the current `rev`, then bumps it
- ✅ Older `base_rev`: both versions kept, page marked conflicted, nothing overwritten
- ✅ Badge in the sidebar, banner on the page, count in the sync status
- ✅ Conflict view with highlighted lines: Keep mine / Keep theirs / Keep both / Merge by hand
- ✅ Automatic merge when the edits touch different paragraphs (3-way merge)
- ✅ Folders, renames, moves and deletes follow the same rule
- ✅ Sync status: synced, syncing, offline, this device only, conflicts
- ✅ Sync on reconnect, on focus, and every few minutes
- ✅ Tests: two devices offline on the same page, delete vs edit, folder move vs edit, clock skew, three devices

## Phase 6: apps
**Android**
- 🟡 Web app bundled in the APK, opens offline
- 🟡 Same storage and sync code
- 🟡 Share to the app (text, links, images), home-screen New page shortcut
- 🟡 Native dictation, back button, keyboard-safe layout
- ⏳ Signed release / Play internal track (needs your keystore). The debug APK installs directly.

**macOS and Windows**
- 🟡 Web app bundled, works with no internet
- 🟡 Global quick capture (⌥⌘N / Ctrl+Alt+N)
- 🟡 Multiple windows, native menu with formatting, right-click menu; Find opens search
- 🟡 Window size and position remembered
- 🟡 Tray / menu bar icon, start at login
- ➖ Dock menu with recent pages (the tray covers it for now)
- ⏳ Auto-update and signed builds (need your signing keys)

## Phase 7: polish
- ✅ Look close to blank.page: light grey, IBM Plex (bundled, works offline), black buttons, soft cards, right-side panels
- ✅ Phone layout with the sidebar as a drawer
- ✅ Nightly D1 backup to R2 (cron ready)
- ✅ Recovery: download a local backup, rebuild this device from the server
