import { useMemo, useRef, useState, type DragEvent } from 'react';
import { lockedTitle, tagsOf, titleOf, type FolderData } from '@bp/core';
import {
  createFolder,
  deleteFolder,
  deleteSmartFolder,
  importFiles,
  isInside,
  matchesSmart,
  moveFolder,
  movePages,
  purgePage,
  reorderPins,
  restorePage,
  trashPage,
  updateFolder,
  type FolderRec,
  type PageRec,
  type SmartRec,
} from '../lib/actions';
import { useSyncState, syncNow } from '../lib/sync';
import { askText, confirmDialog, toast, useMenu, type MenuEntry } from './ui';
import { modKey } from '../lib/settings';

export type View =
  | { type: 'all' }
  | { type: 'folder'; id: string }
  | { type: 'smart'; id: string }
  | { type: 'tag'; tag: string }
  | { type: 'deleted' };

export function pageTitle(p: PageRec) {
  return (p.data.locked ? lockedTitle(p.data) : titleOf(p.data.body)) || 'Untitled';
}

function when(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

/** Pages shown for a view, in display order. */
export function pagesForView(view: View, pages: PageRec[], folders: FolderRec[], smarts: SmartRec[]): PageRec[] {
  const live = pages.filter((p) => !p.data.purgedAt);
  let list: PageRec[];
  let sort: FolderData['sort'] = 'edited';
  switch (view.type) {
    case 'deleted':
      return live.filter((p) => p.data.deletedAt).sort((a, b) => b.data.deletedAt! - a.data.deletedAt!);
    case 'folder': {
      const f = folders.find((x) => x.id === view.id);
      sort = f?.data.sort ?? 'edited';
      list = live.filter((p) => !p.data.deletedAt && p.data.folderId === view.id);
      break;
    }
    case 'smart': {
      const s = smarts.find((x) => x.id === view.id);
      list = s ? live.filter((p) => matchesSmart(s.data, p.data, p.data.locked ? [] : tagsOf(p.data.body), folders)) : [];
      break;
    }
    case 'tag':
      list = live.filter((p) => !p.data.deletedAt && !p.data.locked && tagsOf(p.data.body).includes(view.tag));
      break;
    default:
      list = live.filter((p) => !p.data.deletedAt);
  }
  const cmp =
    sort === 'title'
      ? (a: PageRec, b: PageRec) => pageTitle(a).localeCompare(pageTitle(b))
      : sort === 'created'
        ? (a: PageRec, b: PageRec) => b.data.createdAt - a.data.createdAt
        : (a: PageRec, b: PageRec) => b.data.updatedAt - a.data.updatedAt;
  return list.sort(cmp);
}

interface Props {
  pages: PageRec[];
  folders: FolderRec[];
  smarts: SmartRec[];
  view: View;
  setView: (v: View) => void;
  currentId: string | null;
  openPage: (id: string) => void;
  newPage: () => void;
  openSearch: () => void;
  openSettings: () => void;
  editSmart: (id: string | null) => void;
  pageMenu: (p: PageRec, anchor: Element) => void;
  onClose: () => void;
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
}

export function Sidebar(p: Props) {
  const menu = useMenu();
  const sync = useSyncState();
  const [open, setOpen] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem('bp.openFolders') || '[]')));
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [showViews, setShowViews] = useState(() => localStorage.getItem('bp.showViews') !== '0');
  const anchorIdx = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const folders = useMemo(() => p.folders.filter((f) => !f.data.deletedAt), [p.folders]);
  const smarts = useMemo(() => p.smarts.filter((s) => !s.data.deletedAt), [p.smarts]);
  const live = useMemo(() => p.pages.filter((x) => !x.data.purgedAt && !x.data.deletedAt), [p.pages]);
  const deletedCount = p.pages.filter((x) => x.data.deletedAt && !x.data.purgedAt).length;
  const conflicts = p.pages.filter((x) => x.conflict).length;
  const tags = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of live) if (!x.data.locked) for (const t of tagsOf(x.data.body)) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [live]);

  const list = pagesForView(p.view, p.pages, folders, smarts);
  const showPinned = p.view.type === 'all' || p.view.type === 'folder';
  const pinned = showPinned ? list.filter((x) => x.data.pinned).sort((a, b) => a.data.pinOrder - b.data.pinOrder) : [];
  const rest = showPinned ? list.filter((x) => !x.data.pinned) : list;
  const ordered = [...pinned, ...rest];

  const toggleOpen = (id: string) => {
    const n = new Set(open);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setOpen(n);
    localStorage.setItem('bp.openFolders', JSON.stringify([...n]));
  };

  const countIn = (fid: string) => live.filter((x) => x.data.folderId === fid).length;

  // ---------- drag and drop ----------
  const dragPages = (e: DragEvent, id: string) => {
    const ids = p.selected.has(id) ? [...p.selected] : [id];
    e.dataTransfer.setData('application/x-bp-pages', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };
  const dropOn = (target: string | null | 'trash') => async (e: DragEvent) => {
    e.preventDefault();
    setDropTarget(null);
    const pagesJson = e.dataTransfer.getData('application/x-bp-pages');
    const folderId = e.dataTransfer.getData('application/x-bp-folder');
    if (pagesJson) {
      const ids: string[] = JSON.parse(pagesJson);
      if (target === 'trash') {
        for (const id of ids) await trashPage(id);
        toast(`${ids.length === 1 ? 'Page' : `${ids.length} pages`} moved to Recently Deleted`, { label: 'Undo', run: () => ids.forEach((id) => void restorePage(id)) });
      } else {
        for (const id of ids) {
          const pg = p.pages.find((x) => x.id === id);
          if (pg?.data.deletedAt) await restorePage(id);
        }
        await movePages(ids, target);
      }
      p.setSelected(new Set());
    } else if (folderId && target !== 'trash' && folderId !== target) {
      if (target && isInside(folders, target, folderId)) return toast("A folder can't go inside itself.");
      await moveFolder(folderId, target);
    } else if (e.dataTransfer.files.length && target !== 'trash') {
      const ids = await importFiles(Array.from(e.dataTransfer.files), target);
      if (ids.length) toast(`Imported ${ids.length} page${ids.length > 1 ? 's' : ''}`);
    }
  };
  const over = (key: string) => (e: DragEvent) => {
    e.preventDefault();
    setDropTarget(key);
  };

  // ---------- selection & keyboard ----------
  const clickRow = (e: React.MouseEvent, idx: number, id: string) => {
    if (e.shiftKey && anchorIdx.current !== null) {
      const [a, b] = [anchorIdx.current, idx].sort((x, y) => x - y);
      p.setSelected(new Set(ordered.slice(a, b + 1).map((x) => x.id)));
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      const n = new Set(p.selected);
      if (n.size === 0 && p.currentId) n.add(p.currentId);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      p.setSelected(n);
      anchorIdx.current = idx;
      return;
    }
    anchorIdx.current = idx;
    p.setSelected(new Set());
    p.openPage(id);
  };

  const bulkDelete = async (ids: string[]) => {
    if (p.view.type === 'deleted') {
      if (!(await confirmDialog(`Delete ${ids.length} page${ids.length > 1 ? 's' : ''} forever?`, 'This cannot be undone.', 'Delete forever'))) return;
      for (const id of ids) await purgePage(id);
    } else {
      for (const id of ids) await trashPage(id);
      toast(`${ids.length === 1 ? 'Page' : `${ids.length} pages`} moved to Recently Deleted`, { label: 'Undo', run: () => ids.forEach((id) => void restorePage(id)) });
    }
    p.setSelected(new Set());
  };

  const onListKey = (e: React.KeyboardEvent) => {
    const idx = ordered.findIndex((x) => x.id === p.currentId);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = ordered[Math.max(0, Math.min(ordered.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (!next) return;
      if (e.shiftKey) {
        const n = new Set(p.selected);
        if (p.currentId) n.add(p.currentId);
        n.add(next.id);
        p.setSelected(n);
      }
      p.openPage(next.id);
      listRef.current?.querySelector(`[data-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      const ids = p.selected.size ? [...p.selected] : p.currentId ? [p.currentId] : [];
      if (ids.length) void bulkDelete(ids);
    } else if (e.key === 'Enter') {
      (document.querySelector('.ProseMirror') as HTMLElement | null)?.focus();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      p.setSelected(new Set(ordered.map((x) => x.id)));
    }
  };

  const folderMenu = (f: FolderRec, el: Element) => {
    const sorts: MenuEntry[] = (['edited', 'created', 'title'] as const).map((s) => ({
      label: s === 'edited' ? 'Date edited' : s === 'created' ? 'Date created' : 'Title',
      checked: f.data.sort === s,
      onClick: () => void updateFolder(f.id, { sort: s }),
    }));
    menu.open(el, [
      { label: 'New page here', icon: '＋', onClick: () => (p.setView({ type: 'folder', id: f.id }), p.newPage()) },
      { label: 'New subfolder', icon: '📁', onClick: async () => {
          const name = await askText('New subfolder', '', 'Folder name', 'Create');
          if (name) {
            await createFolder(name, f.id);
            if (!open.has(f.id)) toggleOpen(f.id);
          }
        } },
      { label: 'Rename', icon: '✎', onClick: async () => {
          const name = await askText('Rename folder', f.data.name);
          if (name) await updateFolder(f.id, { name });
        } },
      { label: 'Sort pages by', icon: '⇅', submenu: sorts },
      { label: 'Move to top level', icon: '↑', disabled: !f.data.parentId, onClick: () => void moveFolder(f.id, null) },
      { divider: true },
      { label: 'Delete folder', icon: '🗑', danger: true, onClick: async () => {
          const n = live.filter((x) => x.data.folderId && isInside(folders, x.data.folderId, f.id)).length;
          if (await confirmDialog(`Delete "${f.data.name}"?`, n ? `Its ${n} page${n > 1 ? 's' : ''} and subfolders go to Recently Deleted.` : 'The folder and its subfolders will be deleted.')) {
            await deleteFolder(f.id);
            if (p.view.type === 'folder' && isInside(folders, p.view.id, f.id)) p.setView({ type: 'all' });
          }
        } },
    ]);
  };

  const renderFolders = (parentId: string | null, depth: number): React.ReactNode =>
    folders
      .filter((f) => f.data.parentId === parentId)
      .sort((a, b) => a.data.name.localeCompare(b.data.name))
      .map((f) => {
        const kids = folders.some((x) => x.data.parentId === f.id);
        const active = p.view.type === 'folder' && p.view.id === f.id;
        return (
          <div key={f.id}>
            <div
              className={`nav-row ${active ? 'active' : ''} ${dropTarget === f.id ? 'drop' : ''}`}
              style={{ paddingLeft: 8 + depth * 14 }}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-bp-folder', f.id)}
              onDragOver={over(f.id)}
              onDragLeave={() => setDropTarget(null)}
              onDrop={dropOn(f.id)}
              onClick={() => p.setView({ type: 'folder', id: f.id })}
              onContextMenu={(e) => (e.preventDefault(), folderMenu(f, e.currentTarget))}
            >
              <button className={`twisty ${kids ? '' : 'hidden'}`} aria-label={open.has(f.id) ? 'Collapse' : 'Expand'} onClick={(e) => (e.stopPropagation(), toggleOpen(f.id))}>
                {open.has(f.id) ? '▾' : '▸'}
              </button>
              <span className="nav-icon">📁</span>
              <span className="nav-label">{f.data.name}</span>
              <span className="nav-count">{countIn(f.id) || ''}</span>
              <button className="row-more" aria-label="Folder actions" onClick={(e) => (e.stopPropagation(), folderMenu(f, e.currentTarget))}>
                ⋯
              </button>
            </div>
            {open.has(f.id) && renderFolders(f.id, depth + 1)}
          </div>
        );
      });

  const viewTitle =
    p.view.type === 'all'
      ? 'Pages'
      : p.view.type === 'deleted'
        ? 'Recently Deleted'
        : p.view.type === 'tag'
          ? `#${p.view.tag}`
          : p.view.type === 'folder'
            ? (folders.find((f) => f.id === (p.view as { id: string }).id)?.data.name ?? 'Folder')
            : (smarts.find((s) => s.id === (p.view as { id: string }).id)?.data.name ?? 'Smart folder');

  const syncLabel =
    sync.kind === 'local' ? 'On this device only' : sync.kind === 'syncing' ? 'Syncing…' : sync.kind === 'offline' ? 'Offline, changes saved here' : sync.kind === 'error' ? 'Sync problem' : 'Synced';

  const row = (x: PageRec, idx: number) => (
    <div
      key={x.id}
      data-id={x.id}
      className={`page-row ${x.id === p.currentId ? 'current' : ''} ${p.selected.has(x.id) ? 'selected' : ''} ${x.conflict ? 'conflicted' : ''} ${dropTarget === 'pin:' + x.id ? 'drop' : ''}`}
      draggable
      onDragStart={(e) => dragPages(e, x.id)}
      onDragOver={x.data.pinned ? over('pin:' + x.id) : undefined}
      onDrop={
        x.data.pinned
          ? async (e) => {
              e.preventDefault();
              setDropTarget(null);
              const ids: string[] = JSON.parse(e.dataTransfer.getData('application/x-bp-pages') || '[]');
              if (ids.length !== 1 || !pinned.some((q) => q.id === ids[0])) return;
              const order = pinned.map((q) => q.id).filter((id) => id !== ids[0]);
              order.splice(order.indexOf(x.id), 0, ids[0]);
              await reorderPins(order);
            }
          : undefined
      }
      onClick={(e) => clickRow(e, idx, x.id)}
      onContextMenu={(e) => (e.preventDefault(), p.pageMenu(x, e.currentTarget))}
      title={x.conflict ? 'This page has a sync conflict' : undefined}
    >
      <div className="page-row-main">
        <span className="page-title">
          {x.data.locked && <span className="lock">🔒 </span>}
          {pageTitle(x)}
        </span>
        <span className="page-meta">
          {x.conflict && <span className="badge conflict">Conflict</span>}
          {x.dirty && !x.conflict && sync.kind !== 'local' && <span className="dot-unsynced" title="Not synced yet" />}
          {when(p.view.type === 'deleted' ? x.data.deletedAt! : x.data.updatedAt)}
        </span>
      </div>
      <button className="row-more" aria-label="Page actions" onClick={(e) => (e.stopPropagation(), p.pageMenu(x, e.currentTarget))}>
        ⋯
      </button>
    </div>
  );

  return (
    <aside className="sidebar" aria-label="Pages">
      <div className="sidebar-top">
        <button className="btn primary new-page" onClick={p.newPage} title={`New page (${modKey}+Shift+O)`}>
          ＋ New page
        </button>
        <button className="icon-btn" onClick={p.openSearch} aria-label="Search" title={`Search (${modKey}+K)`}>
          ⌕
        </button>
        <button className="icon-btn only-mobile" onClick={p.onClose} aria-label="Close sidebar">
          ✕
        </button>
      </div>

      <div className="nav">
        <button className="nav-toggle" onClick={() => (setShowViews(!showViews), localStorage.setItem('bp.showViews', showViews ? '0' : '1'))}>
          {showViews ? '▾' : '▸'} Folders
        </button>
        {showViews && (
          <>
            <div
              className={`nav-row ${p.view.type === 'all' ? 'active' : ''} ${dropTarget === 'all' ? 'drop' : ''}`}
              onClick={() => p.setView({ type: 'all' })}
              onDragOver={over('all')}
              onDragLeave={() => setDropTarget(null)}
              onDrop={dropOn(null)}
            >
              <span className="twisty hidden" />
              <span className="nav-icon">🗒</span>
              <span className="nav-label">All pages</span>
              <span className="nav-count">{live.length || ''}</span>
            </div>
            {renderFolders(null, 0)}
            <button
              className="nav-add"
              onClick={async () => {
                const name = await askText('New folder', '', 'Folder name', 'Create');
                if (name) p.setView({ type: 'folder', id: await createFolder(name) });
              }}
            >
              ＋ New folder
            </button>
            {smarts.length > 0 && <div className="nav-heading">Smart folders</div>}
            {smarts.map((s) => (
              <div key={s.id} className={`nav-row ${p.view.type === 'smart' && p.view.id === s.id ? 'active' : ''}`} onClick={() => p.setView({ type: 'smart', id: s.id })}>
                <span className="twisty hidden" />
                <span className="nav-icon">⚙</span>
                <span className="nav-label">{s.data.name}</span>
                <button
                  className="row-more"
                  aria-label="Smart folder actions"
                  onClick={(e) => {
                    e.stopPropagation();
                    menu.open(e.currentTarget, [
                      { label: 'Edit', icon: '✎', onClick: () => p.editSmart(s.id) },
                      { label: 'Delete', icon: '🗑', danger: true, onClick: async () => {
                          await deleteSmartFolder(s.id);
                          if (p.view.type === 'smart' && p.view.id === s.id) p.setView({ type: 'all' });
                        } },
                    ]);
                  }}
                >
                  ⋯
                </button>
              </div>
            ))}
            <button className="nav-add" onClick={() => p.editSmart(null)}>
              ＋ New smart folder
            </button>
            {tags.length > 0 && <div className="nav-heading">Tags</div>}
            {tags.length > 0 && (
              <div className="tag-cloud">
                {tags.map(([t, n]) => (
                  <button key={t} className={`tag ${p.view.type === 'tag' && p.view.tag === t ? 'active' : ''}`} onClick={() => p.setView({ type: 'tag', tag: t })} title={`${n} page${n > 1 ? 's' : ''}`}>
                    #{t}
                  </button>
                ))}
              </div>
            )}
            <div
              className={`nav-row ${p.view.type === 'deleted' ? 'active' : ''} ${dropTarget === 'trash' ? 'drop' : ''}`}
              onClick={() => p.setView({ type: 'deleted' })}
              onDragOver={over('trash')}
              onDragLeave={() => setDropTarget(null)}
              onDrop={dropOn('trash')}
            >
              <span className="twisty hidden" />
              <span className="nav-icon">🗑</span>
              <span className="nav-label">Recently Deleted</span>
              <span className="nav-count">{deletedCount || ''}</span>
            </div>
          </>
        )}
      </div>

      <div className="list-head">
        <span>{viewTitle}</span>
        <span className="muted">{list.length}</span>
      </div>
      {p.view.type === 'deleted' && list.length > 0 && <p className="list-note">Pages are deleted for good after 30 days.</p>}
      {p.selected.size > 1 && (
        <div className="bulk-bar">
          <span>{p.selected.size} selected</span>
          {p.view.type === 'deleted' ? (
            <button className="link-btn" onClick={() => ([...p.selected].forEach((id) => void restorePage(id)), p.setSelected(new Set()))}>
              Restore
            </button>
          ) : (
            <button
              className="link-btn"
              onClick={(e) =>
                menu.open(e.currentTarget, [
                  { label: 'No folder', onClick: () => void movePages([...p.selected], null).then(() => p.setSelected(new Set())) },
                  ...folders.map((f) => ({ label: f.data.name, icon: '📁', onClick: () => void movePages([...p.selected], f.id).then(() => p.setSelected(new Set())) })),
                ])
              }
            >
              Move
            </button>
          )}
          <button className="link-btn danger" onClick={() => void bulkDelete([...p.selected])}>
            Delete
          </button>
          <button className="link-btn" onClick={() => p.setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}
      <div
        className={`page-list ${dropTarget === 'list' ? 'drop' : ''}`}
        ref={listRef}
        tabIndex={0}
        onKeyDown={onListKey}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) over('list')(e);
        }}
        onDragLeave={() => setDropTarget(null)}
        onDrop={(e) => {
          if (e.dataTransfer.files.length) void dropOn(p.view.type === 'folder' ? p.view.id : null)(e);
        }}
      >
        {pinned.length > 0 && <div className="list-section">Pinned</div>}
        {pinned.map((x, i) => row(x, i))}
        {pinned.length > 0 && rest.length > 0 && <div className="list-section">Pages</div>}
        {rest.map((x, i) => row(x, i + pinned.length))}
        {list.length === 0 && <p className="empty-list">{p.view.type === 'deleted' ? 'Nothing here.' : 'No pages yet.'}</p>}
      </div>

      <div className="sidebar-foot">
        <button className={`sync-status ${sync.kind} ${conflicts ? 'has-conflicts' : ''}`} onClick={() => (sync.kind === 'local' ? p.openSettings() : void syncNow())} title={sync.kind === 'error' ? sync.message : 'Sync now'}>
          <span className="sync-dot" />
          {conflicts ? `${conflicts} conflict${conflicts > 1 ? 's' : ''}` : syncLabel}
        </button>
        <button className="icon-btn" onClick={p.openSettings} aria-label="Sync and data settings" title="Sync and data">
          ⚙
        </button>
      </div>
      {menu.node}
    </aside>
  );
}
