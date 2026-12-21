import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { countWords, titleOf } from '@bp/core';
import { db, asRecord } from './lib/db';
import {
  countConflicts,
  createFolder,
  createPage,
  duplicatePage,
  housekeeping,
  lockPage,
  movePages,
  purgePage,
  removeLock,
  renamePage,
  restorePage,
  setPinned,
  snapshotNow,
  trashPage,
  updatePage,
  type FolderRec,
  type PageRec,
  type SmartRec,
} from './lib/actions';
import { downloadDocx, downloadMarkdown, downloadPdf, downloadText } from './lib/export';
import { getSettings, setSettings, useSettings, modKey } from './lib/settings';
import { SHORTCUTS, matches, prettyKeys, type CommandId } from './lib/shortcuts';
import { startSyncLoop } from './lib/sync';
import { Editor, type EditorHandle } from './components/Editor';
import { Sidebar, pagesForView, pageTitle, type View } from './components/Sidebar';
import { SearchDialog } from './components/Search';
import { ConflictView, HistoryPanel, Preview, SharePanel, ShortcutsPanel, SmartFolderDialog } from './components/Panels';
import { SyncDialog } from './components/SyncDialog';
import { AskHost, ToastHost, ask, askText, confirmDialog, toast, useMenu, type MenuEntry } from './components/ui';
import { dictationSupported } from './lib/dictation';
import { saveFile } from './lib/files';
import { setupNativeApp } from './lib/native';

type Panel = 'history' | 'share' | 'shortcuts' | null;

export function App() {
  const settings = useSettings();
  const records = useLiveQuery(() => db.records.toArray(), []);
  const pages = useMemo(() => (records ?? []).filter((r) => r.kind === 'page').map(asRecord) as PageRec[], [records]);
  const folders = useMemo(() => (records ?? []).filter((r) => r.kind === 'folder').map(asRecord) as FolderRec[], [records]);
  const smarts = useMemo(() => (records ?? []).filter((r) => r.kind === 'smartFolder').map(asRecord) as SmartRec[], [records]);

  const [view, setView] = useState<View>({ type: 'all' });
  const [currentId, setCurrentId] = useState<string | null>(getSettings().lastPageId);
  const [panel, setPanel] = useState<Panel>(null);
  const [preview, setPreview] = useState(false);
  const [historyBody, setHistoryBody] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [smartEdit, setSmartEdit] = useState<string | null | undefined>(undefined);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [typing, setTyping] = useState(false);
  const [stats, setStats] = useState({ words: 0, chars: 0 });
  const editorRef = useRef<EditorHandle>(null);
  const restartLoop = useRef<() => void>(() => {});
  const pageMenu = useMenu();
  const settingsMenu = useMenu();
  const started = useRef(false);

  const page = pages.find((p) => p.id === currentId && !p.data.purgedAt) ?? null;
  const isMobile = () => window.innerWidth <= 760;

  const openPage = useCallback((id: string) => {
    if (currentId && currentId !== id) void snapshotNow(currentId);
    setCurrentId(id);
    setSettings({ lastPageId: id });
    setPreview(false);
    setHistoryBody(null);
    setStats({ words: 0, chars: 0 });
    if (isMobile()) setSettings({ sidebarOpen: false });
  }, [currentId]);

  const newPage = useCallback(async (body = '') => {
    const folderId = view.type === 'folder' ? view.id : null;
    if (view.type !== 'folder' && view.type !== 'all') setView({ type: 'all' });
    const id = await createPage({ folderId, body });
    openPage(id);
    setTimeout(() => editorRef.current?.focus(), 50);
    return id;
  }, [view, openPage]);

  // Startup: sync loop, cleanup, first page, launch actions from the native apps.
  useEffect(() => {
    if (!records || started.current) return;
    started.current = true;
    restartLoop.current = startSyncLoop();
    void housekeeping(currentId);
    const params = new URLSearchParams(location.search);
    const live = pages.filter((p) => !p.data.deletedAt && !p.data.purgedAt);
    if (params.has('new')) void newPage();
    else if (!currentId || !live.some((p) => p.id === currentId)) {
      const newest = live.sort((a, b) => b.data.updatedAt - a.data.updatedAt)[0];
      if (newest) openPage(newest.id);
      else void newPage();
    }
    const onNew = () => void newPage();
    const onShared = (e: Event) => void newPage((e as CustomEvent<string>).detail);
    const onSharedFile = async (e: Event) => {
      const d = (e as CustomEvent<{ name: string; type: string; data: string }>).detail;
      const bytes = Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0));
      const id = await saveFile(new Blob([bytes], { type: d.type }), d.name);
      await newPage(`![${d.name.replace(/[[\]]/g, '')}](file:${id})`);
    };
    window.addEventListener('bp:new-page', onNew);
    window.addEventListener('bp:shared-text', onShared);
    window.addEventListener('bp:shared-file', onSharedFile);
    // Native apps wait for this before sending shared content or menu commands.
    (window as unknown as { __bpReady: boolean }).__bpReady = true;
    window.dispatchEvent(new Event('bp:ready'));
    setupNativeApp();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records]);

  useEffect(() => {
    countConflicts(pages);
  }, [pages]);

  useEffect(() => {
    document.title = page ? `${pageTitle(page)} · Page` : 'Page';
  }, [page?.data.body]);

  // ---------- commands ----------

  const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()).catch?.(() => {});

  const run = useCallback(
    (id: CommandId) => {
      switch (id) {
        case 'newPage':
          return void newPage();
        case 'dictate':
          if (!dictationSupported()) return toast('Dictation is not available here. Try Chrome, Edge or Safari, or the Android app.');
          return editorRef.current?.toggleDictation();
        case 'preview':
          return setPreview((v) => !v);
        case 'share':
          return setPanel((p) => (p === 'share' ? null : 'share'));
        case 'focus':
          return setSettings({ focusMode: !getSettings().focusMode });
        case 'fullscreen':
          return void toggleFullscreen();
        case 'toggleTheme': {
          const dark = document.documentElement.dataset.theme === 'dark';
          return setSettings({ theme: dark ? 'light' : 'dark' });
        }
        case 'markdownMode':
          return setSettings({ markdownMode: !getSettings().markdownMode });
        case 'counter':
          return setSettings({ showCounter: !getSettings().showCounter });
        case 'toolbar':
          return setSettings({ showToolbar: !getSettings().showToolbar });
        case 'spellcheck':
          return setSettings({ spellcheck: !getSettings().spellcheck });
        case 'search':
          return setSearchOpen(true);
        case 'sidebar':
          return setSettings({ sidebarOpen: !getSettings().sidebarOpen });
        case 'settings': {
          const btn = document.querySelector('.settings-btn');
          return btn && openSettingsMenu(btn);
        }
        case 'shortcuts':
          return setPanel((p) => (p === 'shortcuts' ? null : 'shortcuts'));
        case 'history':
          return setPanel((p) => (p === 'history' ? null : 'history'));
        case 'newFolder':
          return void askText('New folder', '', 'Folder name', 'Create').then(async (n) => n && setView({ type: 'folder', id: await createFolder(n) }));
        case 'deletePages':
          setSettings({ sidebarOpen: true });
          return toast('Select pages with Shift or ' + modKey + ' click, then press Delete.');
        case 'lock':
          return page && void toggleLock(page);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [newPage, page],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.overlay')) return; // dialogs handle their own keys
      for (const s of SHORTCUTS) {
        if (matches(e, s.keys)) {
          e.preventDefault();
          e.stopPropagation();
          run(s.id);
          return;
        }
      }
      if (e.key === 'Escape') {
        if (preview) setPreview(false);
        else if (panel) setPanel(null);
        else if (getSettings().focusMode) setSettings({ focusMode: false });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [run, preview, panel]);

  // Commands from the desktop app's native menu ("cmd:newPage", "fmt:bold", ...).
  useEffect(() => {
    const onMenu = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const ed = editorRef.current?.editor;
      if (id.startsWith('cmd:')) return run(id.slice(4) as CommandId);
      if (!ed) return;
      const c = ed.chain().focus();
      const fmt: Record<string, () => unknown> = {
        'fmt:bold': () => c.toggleBold().run(),
        'fmt:italic': () => c.toggleItalic().run(),
        'fmt:underline': () => c.toggleUnderline().run(),
        'fmt:strike': () => c.toggleStrike().run(),
        'fmt:code': () => c.toggleCode().run(),
        'fmt:h1': () => c.toggleHeading({ level: 1 }).run(),
        'fmt:h2': () => c.toggleHeading({ level: 2 }).run(),
        'fmt:h3': () => c.toggleHeading({ level: 3 }).run(),
        'fmt:bullet': () => c.toggleBulletList().run(),
        'fmt:numbered': () => c.toggleOrderedList().run(),
        'fmt:checklist': () => c.toggleTaskList().run(),
        'fmt:quote': () => c.toggleBlockquote().run(),
        'fmt:divider': () => c.setHorizontalRule().run(),
        'fmt:link': () => editorRef.current?.promptLink(),
      };
      fmt[id]?.();
    };
    window.addEventListener('bp:menu', onMenu);
    return () => window.removeEventListener('bp:menu', onMenu);
  }, [run]);

  // Header fades while typing and comes back on mouse move.
  useEffect(() => {
    const show = () => setTyping(false);
    window.addEventListener('mousemove', show);
    return () => window.removeEventListener('mousemove', show);
  }, []);

  // ---------- page actions ----------

  async function toggleLock(p: PageRec) {
    if (p.data.locked) {
      const r = await ask({ title: 'Remove lock', text: 'The page will be stored as plain text again.', fields: [{ name: 'pw', label: 'Password', type: 'password' }], confirm: 'Remove lock' });
      if (!r) return;
      try {
        await removeLock(p.id, r.pw);
        toast('Lock removed');
      } catch {
        toast('Wrong password');
      }
      return;
    }
    const r = await ask({
      title: 'Lock page',
      text: 'The page is encrypted on this device and on the server. If you forget the password, the page can’t be recovered.',
      fields: [
        { name: 'pw', label: 'Password', type: 'password' },
        { name: 'pw2', label: 'Repeat password', type: 'password' },
      ],
      confirm: 'Lock',
      validate: (v) => (v.pw.length < 4 ? 'Use at least 4 characters.' : v.pw !== v.pw2 ? 'The passwords don’t match.' : null),
    });
    if (!r) return;
    if (p.data.shareSlug) toast('The share link was removed because locked pages can’t be shared.');
    await lockPage(p.id, r.pw);
    toast('Page locked');
  }

  const openPageMenu = (p: PageRec, anchor: Element) => {
    const deleted = !!p.data.deletedAt;
    const folderEntries: MenuEntry[] = [
      { label: 'No folder', checked: !p.data.folderId, onClick: () => void movePages([p.id], null) },
      ...folders.filter((f) => !f.data.deletedAt).sort((a, b) => a.data.name.localeCompare(b.data.name)).map((f) => ({ label: f.data.name, checked: p.data.folderId === f.id, onClick: () => void movePages([p.id], f.id) })),
      { divider: true },
      { label: 'New folder…', icon: '＋', onClick: async () => {
          const n = await askText('New folder', '', 'Folder name', 'Create');
          if (n) await movePages([p.id], await createFolder(n));
        } },
    ];
    const entries: MenuEntry[] = deleted
      ? [
          { label: 'Restore', icon: '↩', onClick: () => void restorePage(p.id) },
          { label: 'Delete forever', icon: '🗑', danger: true, onClick: async () => {
              if (await confirmDialog('Delete forever?', `"${pageTitle(p)}" will be deleted on all your devices. This can’t be undone.`, 'Delete forever')) await purgePage(p.id);
            } },
        ]
      : [
          { label: p.data.pinned ? 'Unpin' : 'Pin', icon: '📌', onClick: () => void setPinned(p.id, !p.data.pinned) },
          { label: 'Rename', icon: '✎', disabled: p.data.locked, onClick: async () => {
              const t = await askText('Rename page', titleOf(p.data.body), 'Title');
              if (t !== null && t !== '') await renamePage(p.id, t);
            } },
          { label: 'Move to', icon: '📁', submenu: folderEntries },
          { label: 'History', icon: '🕘', hint: prettyKeys('mod+shift+h'), onClick: () => (openPage(p.id), setPanel('history')) },
          { label: 'Download', icon: '⬇', disabled: p.data.locked, submenu: [
              { label: 'Markdown (.md)', onClick: () => void downloadMarkdown(p.data.body) },
              { label: 'Plain text (.txt)', onClick: () => void downloadText(p.data.body) },
              { label: 'PDF', onClick: () => void downloadPdf(p.data.body) },
              { label: 'Word (.docx)', onClick: () => void downloadDocx(p.data.body) },
            ] },
          { label: 'Duplicate', icon: '⧉', onClick: async () => {
              const id = await duplicatePage(p.id);
              if (id) openPage(id);
            } },
          { label: p.data.locked ? 'Remove lock' : 'Lock', icon: '🔒', onClick: () => void toggleLock(p) },
          { label: 'Share', icon: '↗', hint: prettyKeys('mod+shift+s'), disabled: p.data.locked, onClick: () => (openPage(p.id), setPanel('share')) },
          { divider: true },
          { label: 'Delete', icon: '🗑', danger: true, onClick: async () => {
              await trashPage(p.id);
              toast('Moved to Recently Deleted', { label: 'Undo', run: () => void restorePage(p.id) });
              if (p.id === currentId) {
                const next = pagesForView(view, pages, folders, smarts).find((x) => x.id !== p.id);
                if (next) openPage(next.id);
                else void newPage();
              }
            } },
        ];
    pageMenu.open(anchor, entries);
  };

  function openSettingsMenu(anchor: Element) {
    const s = getSettings();
    const pick = <K extends 'theme' | 'font' | 'size'>(key: K, opts: Array<[string, string]>): MenuEntry[] =>
      opts.map(([v, label]) => ({ label, checked: s[key] === v, onClick: () => setSettings({ [key]: v } as never) }));
    settingsMenu.open(
      anchor,
      [
        { label: 'Markdown mode', checked: s.markdownMode, hint: prettyKeys('mod+shift+m'), onClick: () => run('markdownMode') },
        { label: 'Theme', icon: '◐', submenu: pick('theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]) },
        { label: 'Typeface', icon: 'Aa', submenu: pick('font', [['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono']]) },
        { label: 'Text size', icon: '↕', submenu: pick('size', [['small', 'Small'], ['regular', 'Regular'], ['large', 'Large']]) },
        { divider: true },
        { label: 'Word counter', checked: s.showCounter, hint: prettyKeys('mod+shift+y'), onClick: () => run('counter') },
        { label: 'Word goal…', icon: '🎯', disabled: !page, onClick: async () => {
            if (!page) return;
            const v = await askText('Word goal for this page', String(page.data.wordGoal || ''), 'Words (0 for none)', 'Set');
            if (v !== null) {
              await updatePage(page.id, { wordGoal: Math.max(0, Number(v) || 0), updatedAt: page.data.updatedAt });
              setSettings({ showCounter: true });
            }
          } },
        { label: 'Formatting toolbar', checked: s.showToolbar, hint: prettyKeys('mod+shift+l'), onClick: () => run('toolbar') },
        { label: 'Spellcheck', checked: s.spellcheck, onClick: () => run('spellcheck') },
        { label: 'Focus mode', checked: s.focusMode, hint: prettyKeys('mod+.'), onClick: () => run('focus') },
        { label: 'Full screen', icon: '⛶', hint: prettyKeys('mod+shift+f'), onClick: () => run('fullscreen') },
        { divider: true },
        { label: 'Shortcuts', icon: '⌨', hint: prettyKeys('mod+shift+k'), onClick: () => run('shortcuts') },
        { label: 'Sync and data', icon: '⚙', onClick: () => setSyncOpen(true) },
      ],
      'right',
    );
  }

  // ---------- render ----------

  // The counter shows live editor numbers; until the first keystroke it counts the saved text.
  const words = stats.words || (page && !page.data.locked ? countWords(page.data.body) : 0);
  const goal = page?.data.wordGoal ?? 0;
  const reached = goal > 0 && words >= goal;
  const prevReached = useRef(false);
  useEffect(() => {
    if (reached && !prevReached.current && settings.showCounter) toast('🎉 Word goal reached!');
    prevReached.current = reached;
  }, [reached, settings.showCounter]);

  const showSidebar = settings.sidebarOpen && !settings.focusMode;

  return (
    <div className={`app ${showSidebar ? 'with-sidebar' : ''} ${settings.focusMode ? 'focus' : ''} ${typing ? 'typing' : ''} ${panel ? 'with-panel' : ''}`}>
      {showSidebar && <div className="scrim only-mobile" onClick={() => setSettings({ sidebarOpen: false })} />}
      {showSidebar && (
        <Sidebar
          pages={pages}
          folders={folders}
          smarts={smarts}
          view={view}
          setView={(v) => (setView(v), setSelected(new Set()))}
          currentId={currentId}
          openPage={openPage}
          newPage={() => void newPage()}
          openSearch={() => setSearchOpen(true)}
          openSettings={() => setSyncOpen(true)}
          editSmart={(id) => setSmartEdit(id)}
          pageMenu={openPageMenu}
          onClose={() => setSettings({ sidebarOpen: false })}
          selected={selected}
          setSelected={setSelected}
        />
      )}

      <main className="main">
        <header className="topbar">
          <button className="icon-btn" aria-label="Toggle sidebar" title={`Pages (${prettyKeys('mod+s')})`} onClick={() => run('sidebar')}>
            ☰
          </button>
          {page && (
            <button className="title-btn" onClick={(e) => openPageMenu(page, e.currentTarget)} title="Page actions">
              {page.data.locked && '🔒 '}
              {pageTitle(page)}
            </button>
          )}
          <span className="spacer" />
          {preview && (
            <button className="btn" onClick={() => setPreview(false)}>
              Exit preview
            </button>
          )}
          {page && !page.data.locked && (
            <button className="btn" onClick={() => run('share')} title={`Share (${prettyKeys('mod+shift+s')})`}>
              Share
            </button>
          )}
          <button className="icon-btn settings-btn" aria-label="Settings" title={`Settings (${prettyKeys('mod+shift+,')})`} onClick={(e) => openSettingsMenu(e.currentTarget)}>
            ⋯
          </button>
        </header>

        {page?.conflict && (
          <div className="conflict-banner" role="alert">
            <span>⚠ This page was also changed on another device. Both versions are kept.</span>
            <button className="btn" onClick={() => setConflictOpen(true)}>
              Review
            </button>
          </div>
        )}
        {page?.data.deletedAt && (
          <div className="deleted-banner">
            <span>This page is in Recently Deleted.</span>
            <button className="btn" onClick={() => void restorePage(page.id)}>
              Restore
            </button>
          </div>
        )}

        <div className="scroller">
          <div className="column">
            {page && (historyBody !== null || preview) ? (
              <Preview body={historyBody ?? (page.data.locked ? '' : page.data.body)} onOpenPage={openPage} label={historyBody !== null ? 'Older version' : 'Preview'} />
            ) : null}
            {page && (
              <div style={{ display: historyBody !== null || preview ? 'none' : undefined }}>
                <Editor
                  key={page.id}
                  ref={editorRef}
                  page={page}
                  hooks={{ pickPageLink: (insert) => pickPage(pages, insert) }}
                  onOpenPage={openPage}
                  onTyping={() => setTyping(true)}
                  onStats={settings.showCounter ? setStats : noop}
                />
              </div>
            )}
          </div>
        </div>

        {settings.showToolbar && page && !preview && <Toolbar editor={editorRef} run={run} />}

        {settings.showCounter && page && (
          <div className="counter" aria-live="off">
            {goal > 0 && (
              <div className="goal" title={`Goal: ${goal} words`}>
                <div className={`goal-bar ${reached ? 'done' : ''}`} style={{ width: `${Math.min(100, (words / goal) * 100)}%` }} />
              </div>
            )}
            <span>
              {words} words · {stats.chars || (page && !page.data.locked ? page.data.body.length : 0)} characters{goal > 0 ? ` · goal ${goal}` : ''}
            </span>
          </div>
        )}
      </main>

      {panel === 'history' && page && <HistoryPanel page={page} onClose={() => setPanel(null)} onPreview={setHistoryBody} />}
      {panel === 'share' && page && <SharePanel page={page} onClose={() => setPanel(null)} />}
      {panel === 'shortcuts' && <ShortcutsPanel onClose={() => setPanel(null)} run={run} />}

      {searchOpen && <SearchDialog pages={pages} folders={folders} currentId={currentId} onOpen={(id) => openPage(id)} onClose={() => setSearchOpen(false)} />}
      {syncOpen && <SyncDialog onClose={() => setSyncOpen(false)} restartLoop={() => restartLoop.current()} />}
      {conflictOpen && page?.conflict && <ConflictView page={page} onClose={() => setConflictOpen(false)} onOpenPage={openPage} />}
      {smartEdit !== undefined && (
        <SmartFolderDialog smart={smarts.find((s) => s.id === smartEdit) ?? null} folders={folders} onClose={() => setSmartEdit(undefined)} onSaved={(id) => setView({ type: 'smart', id })} />
      )}
      {pageMenu.node}
      {settingsMenu.node}
      <AskHost />
      <ToastHost />
    </div>
  );
}

const noop = () => {};

async function pickPage(pages: PageRec[], insert: (id: string, title: string) => void) {
  const r = await ask({ title: 'Link to page', fields: [{ name: 'q', label: 'Page title', placeholder: 'Start typing a title' }], confirm: 'Link' });
  if (!r) return;
  const q = r.q.toLowerCase().trim();
  const hit = pages
    .filter((p) => !p.data.deletedAt && !p.data.purgedAt)
    .map((p) => ({ p, t: pageTitle(p) }))
    .sort((a, b) => (a.t.toLowerCase() === q ? -1 : b.t.toLowerCase() === q ? 1 : 0))
    .find(({ t }) => t.toLowerCase().includes(q));
  if (hit) insert(hit.p.id, hit.t);
  else toast('No page with that title.');
}

function Toolbar({ editor, run }: { editor: React.RefObject<EditorHandle | null>; run: (id: CommandId) => void }) {
  const e = () => editor.current?.editor;
  const b = (label: string, title: string, fn: () => void) => (
    <button className="tb" title={title} aria-label={title} onMouseDown={(ev) => (ev.preventDefault(), fn())}>
      {label}
    </button>
  );
  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      {b('B', 'Bold', () => e()?.chain().focus().toggleBold().run())}
      {b('I', 'Italic', () => e()?.chain().focus().toggleItalic().run())}
      {b('U', 'Underline', () => e()?.chain().focus().toggleUnderline().run())}
      {b('S', 'Strikethrough', () => e()?.chain().focus().toggleStrike().run())}
      <span className="tb-sep" />
      {b('H1', 'Heading 1', () => e()?.chain().focus().toggleHeading({ level: 1 }).run())}
      {b('H2', 'Heading 2', () => e()?.chain().focus().toggleHeading({ level: 2 }).run())}
      {b('H3', 'Heading 3', () => e()?.chain().focus().toggleHeading({ level: 3 }).run())}
      <span className="tb-sep" />
      {b('•', 'Bulleted list', () => e()?.chain().focus().toggleBulletList().run())}
      {b('1.', 'Numbered list', () => e()?.chain().focus().toggleOrderedList().run())}
      {b('☑', 'Checklist', () => e()?.chain().focus().toggleTaskList().run())}
      {b('❝', 'Quote', () => e()?.chain().focus().toggleBlockquote().run())}
      {b('🔗', 'Link', () => editor.current?.promptLink())}
      {b('🎙', 'Dictate', () => run('dictate'))}
    </div>
  );
}
