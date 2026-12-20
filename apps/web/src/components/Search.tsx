import { useEffect, useMemo, useRef, useState } from 'react';
import { searchPages, tagsOf } from '@bp/core';
import type { FolderRec, PageRec } from '../lib/actions';
import { isInside } from '../lib/actions';
import { pageTitle } from './Sidebar';

function Highlight({ text, ranges }: { text: string; ranges: Array<[number, number]> }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  ranges.forEach(([a, b], i) => {
    if (a < last) return;
    out.push(text.slice(last, a), <mark key={i}>{text.slice(a, b)}</mark>);
    last = b;
  });
  out.push(text.slice(last));
  return <>{out}</>;
}

/** Ctrl+K: instant full-text search, grouped "This page" / "Other pages", filter by folder or tag. */
export function SearchDialog(props: { pages: PageRec[]; folders: FolderRec[]; currentId: string | null; onOpen: (id: string, query: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('');
  const [tag, setTag] = useState('');
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const folders = props.folders.filter((f) => !f.data.deletedAt);
  const tags = useMemo(() => [...new Set(props.pages.filter((p) => !p.data.locked && !p.data.deletedAt).flatMap((p) => tagsOf(p.data.body)))].sort(), [props.pages]);
  const hits = useMemo(() => {
    const folderIds = folder ? new Set(folders.filter((f) => isInside(folders, f.id, folder)).map((f) => f.id)) : null;
    const data = props.pages.map((p) => ({ id: p.id, data: p.data }));
    if (!q.trim() && !tag && !folder) {
      // Recent pages.
      return data
        .filter((p) => !p.data.deletedAt && !p.data.purgedAt)
        .sort((a, b) => b.data.updatedAt - a.data.updatedAt)
        .slice(0, 8)
        .map((p) => ({ id: p.id, title: pageTitle({ data: p.data } as PageRec), snippet: '', ranges: [] as Array<[number, number]>, score: 0 }));
    }
    return searchPages(data, q, { folderIds, tag: tag || null, limit: 40 });
  }, [q, folder, tag, props.pages]);

  const thisPage = hits.filter((h) => h.id === props.currentId && q.trim());
  const others = hits.filter((h) => !(h.id === props.currentId && q.trim()));
  const flat = [...thisPage, ...others];

  const open = (id: string) => {
    props.onOpen(id, q);
    props.onClose();
  };

  return (
    <div className="overlay top" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="search-box" role="dialog" aria-label="Search">
        <input
          ref={input}
          value={q}
          placeholder="Search pages"
          onChange={(e) => (setQ(e.target.value), setIdx(0))}
          onKeyDown={(e) => {
            if (e.key === 'Escape') props.onClose();
            if (e.key === 'ArrowDown') (e.preventDefault(), setIdx((i) => Math.min(flat.length - 1, i + 1)));
            if (e.key === 'ArrowUp') (e.preventDefault(), setIdx((i) => Math.max(0, i - 1)));
            if (e.key === 'Enter' && flat[idx]) open(flat[idx].id);
          }}
        />
        <div className="search-filters">
          <select value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Folder">
            <option value="">All folders</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.data.name}
              </option>
            ))}
          </select>
          <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag">
            <option value="">Any tag</option>
            {tags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>
        </div>
        <div className="search-results">
          {!q.trim() && !tag && !folder && <div className="list-section">Recent</div>}
          {thisPage.length > 0 && <div className="list-section">This page</div>}
          {thisPage.map((h) => (
            <Result key={'t' + h.id} h={h} active={flat.indexOf(h) === idx} onOpen={open} />
          ))}
          {thisPage.length > 0 && others.length > 0 && <div className="list-section">Other pages</div>}
          {others.map((h) => (
            <Result key={h.id} h={h} active={flat.indexOf(h) === idx} onOpen={open} />
          ))}
          {flat.length === 0 && <p className="empty-list">No pages match.</p>}
        </div>
      </div>
    </div>
  );
}

function Result({ h, active, onOpen }: { h: { id: string; title: string; snippet: string; ranges: Array<[number, number]> }; active: boolean; onOpen: (id: string) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <button ref={ref} className={`result ${active ? 'active' : ''}`} onClick={() => onOpen(h.id)}>
      <span className="result-title">{h.title}</span>
      {h.snippet && (
        <span className="result-snippet">
          <Highlight text={h.snippet} ranges={h.ranges} />
        </span>
      )}
    </button>
  );
}
