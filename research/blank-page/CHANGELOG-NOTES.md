# What blank.page's changelog (/updates) tells us

Read on 19 Dec 2026. The changelog runs from 4 Nov 2025 to 18 Dec 2026. Grouped by topic, newest first, in our own words.

## Desktop app (Mac, Nov–Dec 2026)
- Opens straight into the editor, remembers window size and position.
- Native menu bar with formatting/editing commands and their shortcuts; native writing menu; right-click cut/copy/paste, formatting, links, divider; native spelling corrections.
- Dock icon right-click: new page or jump to a recent page.
- Frosted sidebar on Mac.
- Find in page (⌘F, ⌘G / ⇧⌘G, ⌘E), smart quotes and dashes follow system settings, native macOS Share sheet.
- Multiple windows; native tabs added then removed (they covered the header).
- Quick capture from anywhere: ⌥⌘N opens a fresh page even when the app is in the background (can be turned off).

## Pages and sidebar
- Flat list sorted by last edited (alphabetical and created-date sorts were added then removed).
- Pin pages; Pinned section; drag to reorder pins; drag back to unpin.
- Arrow keys move through pages; Delete key deletes the open page after confirmation.
- Bulk delete with Shift+Click range and Ctrl/Cmd+Click multi-select.
- Projects (folder-like groups) existed from March to 3 Dec 2026, then removed.
- Empty pages are cleaned up automatically. Clearing a page also clears its title and pin (Undo brings them back).
- Auto-title from the first line; AI-generated title when there is no heading.

## Editor
- Rich text (WYSIWYG) since Jan 2026, Markdown underneath; Markdown mode shows raw symbols.
- Bold, italic, underline, strikethrough, inline code, headings 1–3, bulleted and numbered lists, quotes, links, images, dividers (`---`), tables (carried into Word export), checkboxes in preview.
- Slash menu, emoji picker (`:`), @-mention menu (seen in an older note).
- Paste images; drag and drop text files to import.
- Tab/Shift+Tab indent; Shift+Click selection; Ctrl+Arrow word moves; good support for accents, emoji and non-Latin scripts; IME (Japanese/Chinese) safe.
- Writing goals per page with progress bar and confetti.

## Focus
- Focus mode (⌘.) hides the header until Esc. Full screen. Auto-hide of the header while typing is always on.

## Dictation
- ⌘D streams speech into the page; punctuation and filler-word removal; auto-stop on silence; free users capped at one minute with an upgrade offer.

## AI editor (likely Beta now)
- Proofread (⌘J) with inline keep/reject, Ask to edit (⌘⇧J), presets (Proofread, Shorten, Improve), back/forward through AI turns, report a bad answer.

## Search
- ⌘K page search, instant, by title and content, grouped "This page" / "Other pages", with snippets.

## Sharing
- Public read-only link; link previews show a page snapshot and the author; tab icon is the author's avatar; copy as Markdown or plain text; download .md; links never expire; custom handle `blank.page/@name` (paid).

## Export
- Per page: Markdown, Plain text, PDF, Word (.docx with headings, lists, tables, underline), Google Docs.
- All pages: zip of Markdown files.
- CLI: `npm install -g @blankdotpage/cli` to create, update, view, delete, share and unshare pages from the terminal.

## Sync and reliability notes (useful lessons for us)
- Pages are kept locally and synced to the server; the app keeps working while their database is down.
- They had bugs where local pages vanished or drifted out of sync, and a page reopened in a session loaded blank and overwrote saved content. They fixed it with automatic healing on the next visit and a "data recovery" button for corrupted local storage.
- Rapid switching across multiple tabs once caused content mismatch.
- Lesson: we need per-page revisions, never overwrite a newer server copy with an older local one, and show conflicts instead of guessing.

## Plans and pricing history
- Free page limit 1 → 3 (Nov 2025) → unlimited for everyone (May 2026).
- Paid plan "Supporter" subscription → renamed "Believer" (Sep 2026) → one-time purchase (Sep 2026). Typefaces made free for everyone. Images and custom handles moved to Believer.
