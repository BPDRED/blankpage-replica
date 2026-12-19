# blank.page research

Research done on 19 December 2026 by signing in to blank.page with Redouane's account (Free plan), creating one test page ("Claude research test page"), and reading every menu, dialog and public page. No existing page or setting was changed.

Files in this folder:

- `README.md`: this report (what blank.page is and does)
- `SCREENSHOTS.md`: the 30 screenshots with a caption each (images in `screenshots/`)
- `CHANGELOG-NOTES.md`: what the public changelog (/updates) reveals about features and history
- `BUILD-CHECKLIST.md`: the checklist to build our own app (web, Android, macOS, Windows, sync)

---

## 1. What blank.page is

A minimal, distraction-free writing app in the browser. Tagline: "The simplest way to write. No setup or fuss, just open a tab and start writing." Made by two people (René Galindo, Mo Boudra), self-funded. Design principles: **Instantly useful** (no setup), **Invisible by design** (UI gets out of the way), **Built to last**.

You can write without an account. Signing in saves pages to the cloud.

## 2. Screens and features (as seen live)

### Sign in (screens 01–03)
- Passwordless email only: "Continue with email" → "Sign in or create your account" → 6 separate digit boxes, "Resend code", "Verify code".
- The email (from `noreply@blank.page`) carries the 6-digit code and a magic sign-in link.
- Writing done while signed out is kept after sign-in.

### Layout (screens 04, 21, 28, 29)
- Left sidebar (toggle button top-left, Ctrl+S): "New page" button (Ctrl+Shift+O), one flat "Pages" list sorted by last edited, a "Pinned" section appears when something is pinned. Each row has a "⋯" page-actions button.
- Sidebar footer: avatar initial + email (account menu) and a search icon.
- Top bar: current page title (clicking it opens the same page-actions menu), "Share", "⋯" (settings).
- The whole header fades away while you type (auto-hide) and comes back when you move the mouse.
- Editor column is centred, ~700px wide. Placeholder: "Start writing, or type / for commands".
- On a phone-width screen the sidebar slides over the page as a drawer.
- **There are no folders.** They had "Projects" (folder-like) until 3 Dec 2026, then removed them: "every page now shows in one simple list".

### Page model
- A page is one Markdown document. The **first line is the title** (auto-title from first line, AI title if no heading).
- Pages autosave continuously; nothing to press.
- Empty pages are cleaned up automatically.

### Editor (screens 11, 12, 26)
- WYSIWYG that is Markdown underneath. Typing `**bold**`, `*italic*`, `` `code` ``, `> ` converts live.
- Lists keep the visible `- ` and `1. ` markers (plain-text look); Enter continues the list, Enter on an empty item ends it.
- `- [ ]` is stored but shown as text in the editor; Preview renders it as a checkbox (read-only).
- Slash menu (`/` at start of line): Dictate (Ctrl+D), Heading 1/2/3 (`#`, `##`, `###`), Bulleted list (`-`), Numbered list (`1.`), Quote (`>`), Link (Ctrl+Shift+U), Image, Divider (`---`).
- Emoji picker: type `:` + name (e.g. `:smi`) → searchable list.
- Paste a URL over selected text → link. Paste/drag images (paid).
- Optional floating "Formatting toolbar" (bold, italic, strikethrough, headings, lists, link, dictate).
- Tab / Shift+Tab indentation, smart selection keys, Ctrl+Alt+1/2/3 headings.
- Version history records edits automatically ("6:43pm +34 words").

### Settings menu "⋯" (screen 09)
- Markdown mode (toggle): "Shows formatting as symbols, like **bold**" (raw Markdown view).
- Theme: System / Light / Dark.
- Typeface: Sans (IBM Plex Sans), Serif, Mono.
- Text size: Small / Regular / Large.
- Word counter (with an optional per-page word goal + progress bar and confetti when reached).
- Formatting toolbar (toggle).
- Spellcheck (toggle).
- Shortcuts (Ctrl+Shift+K).

### Keyboard shortcuts (screen 10)
| Group | Action | Keys |
|---|---|---|
| Page | New page | Ctrl+Shift+O |
| Page | Dictate | Ctrl+D |
| Page | Preview | Ctrl+P |
| Page | Share | Ctrl+Shift+S |
| View | Focus mode | Ctrl+. |
| View | Full screen | Ctrl+Shift+F |
| View | Toggle theme | Ctrl+Shift+E |
| View | Markdown mode | Ctrl+Shift+M |
| View | Show counter | Ctrl+Shift+Y |
| View | Show formatting | Ctrl+Shift+L |
| View | Show spellcheck | (none) |
| Go to | Search | Ctrl+K |
| Go to | Pages (sidebar) | Ctrl+S |
| Go to | Settings | Ctrl+Shift+, |
| Go to | Shortcuts | Ctrl+Shift+K |
| Go to | Version history | Ctrl+Shift+H |
| Go to | Delete pages | (none) |

Every row in the Shortcuts panel is also clickable to run the action. (Cmd instead of Ctrl on Mac.)

### Search (screens 13, 14)
- Ctrl+K opens a centred search box. Empty: "Recent" pages. Typing: instant full-text search across titles and content, grouped "This page" / "Other pages", with a highlighted snippet.

### Page actions menu (screens 15, 16)
- Pin, Rename, History, Download, Delete.
- Download → File: Markdown, Plain text, PDF, Word (.docx). Send to: Google Docs.

### Version history (screen 17)
- Side panel. "Current version" + entries grouped Today / Yesterday / date, each with time and "+N words / −N words".
- Clicking an entry previews it rendered on the page; "Keep this version" restores (in place, with Undo).

### Preview (screen 20)
- Ctrl+P: renders the page as clean HTML (real bullets, checkboxes, styled quote). "Exit preview" top-left.

### Share (screens 18, 19)
- Side panel: "Create a link anyone can read." Author line with avatar + "Add your name", "⋯" → Edit profile / Claim handle, black "Create link" button.
- Shared page = public read-only URL `blank.page/@handle/...` with copy (Markdown / plain text) and download (.md). Link preview shows a snapshot of the page and author. Links never expire. Clearing a shared page deletes its link (with Undo).
- (Not tested: creating a public link, to avoid publishing anything.)

### Account (screens 05, 06, 08)
- Account menu: Account, Feedback, Updates, Sign out.
- Account dialog: Email, Plan (Free ›), Beta toggle (early features), Edit profile ›, Export pages (zip of Markdown, `/api/export-pages`), Delete account.
- Profile: Avatar upload, Name, Handle `blank.page/@…` (handle locked on Free).

### Feedback (screen 30)
- Text box "Once upon a time…", Send, and the two founders' avatars with an "online" dot.

### Dictation
- Ctrl+D starts speech-to-text streamed into the page (grey while streaming, then confirmed), auto punctuation and filler-word removal, auto-stop on silence. Free users are capped at 1 minute per recording. In our cloud browser it showed "No microphone was found."

### Public pages (screens 01, 22–25)
- `/welcome` intro panel, `/about`, `/about/principles`, `/updates` (long changelog written by Claude Code), `/terms` → Terms of Service, Privacy Policy. Newsletter on Substack.

## 3. Paid plan: "Believer" (screens 07, 27)

One-time payment, not a subscription: **$60 once** (shown crossed from $100). Unlocks:
- Images in any page (upload, paste, drag and drop)
- Unlimited pages (the paywall still lists it, though the changelog says pages became unlimited for everyone in May 2026)
- Sync across devices
- Custom @handle for sharing
- Voice dictation without the 1-minute cap
- Mac app (shown as "Coming soon" in the paywall, but the changelog already describes a working Mac desktop app with quick capture ⌥⌘N, multiple windows, find in page ⌘F, native share sheet, Dock menu, native spellcheck)

Since this is our personal app, every Believer feature goes in by default.

## 4. Things seen only in the changelog (not visible in the current UI)
- AI editor: Proofread (Cmd+J, inline keep/reject), "Ask to edit" (Cmd+Shift+J), presets Shorten / Improve, AI auto-titles. Cmd+J did nothing in our session, so it is probably Beta-only or removed now.
- Command-line tool: `npm install -g @blankdotpage/cli` to create, view, update, delete, share pages from the terminal.
- Projects (folders) existed March–December 2026 and were removed.
- Drag and drop pages in the sidebar; arrow-key navigation; bulk delete with Shift/Ctrl click.

## 5. Tech observations
- Single-page web app; pages are stored locally first and synced to their server ("local documents keep working even when the database is unavailable", "pages could drift out of sync … heals automatically on next visit").
- Content format is Markdown; exports are Markdown, txt, PDF, docx; Google Docs export.
- Default font IBM Plex Sans; very light grey background (#f9f9f9 look), black primary buttons, soft rounded cards, dim overlay behind dialogs, side panels slide in from the right.
