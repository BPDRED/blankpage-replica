import { useEffect, useMemo, useState } from 'react';
import { conflictMarkers, countWords, diffLines, merge3, titleOf, type PageData, type SmartFolderData } from '@bp/core';
import { localVersions, resolve, saveSmartFolder, savePageBody, snapshotNow, type FolderRec, type PageRec, type SmartRec } from '../lib/actions';
import { api, apiBase } from '../lib/sync';
import { SHORTCUTS, EDITOR_SHORTCUTS, prettyKeys, type CommandId } from '../lib/shortcuts';
import { hydrateFiles, renderMarkdown } from '../lib/render';
import { Dialog, toast } from './ui';
import { updatePage } from '../lib/actions';

// ---------- shortcuts ----------

export function ShortcutsPanel(props: { onClose: () => void; run: (id: CommandId) => void }) {
  const groups = ['Page', 'View', 'Go to'] as const;
  return (
    <aside className="side-panel" aria-label="Shortcuts">
      <div className="panel-head">
        <h2>Shortcuts</h2>
        <button className="icon-btn" onClick={props.onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="panel-body">
        {groups.map((g) => (
          <section key={g}>
            <h3>{g}</h3>
            {SHORTCUTS.filter((s) => s.group === g).map((s) => (
              <button key={s.id} className="shortcut-row" onClick={() => props.run(s.id)}>
                <span>{s.label}</span>
                <kbd>{prettyKeys(s.keys)}</kbd>
              </button>
            ))}
          </section>
        ))}
        <section>
          <h3>Editing</h3>
          {EDITOR_SHORTCUTS.map(([label, keys]) => (
            <div key={label} className="shortcut-row static">
              <span>{label}</span>
              <kbd>{prettyKeys(keys)}</kbd>
            </div>
          ))}
          <p className="muted small">Markdown works as you type: #, ##, ###, -, 1., [ ], &gt;, ---, **bold**, *italic*, ~~strike~~, `code`. Type / for commands and : for emoji.</p>
        </section>
      </div>
    </aside>
  );
}

// ---------- version history ----------

interface Version {
  at: number;
  body: string;
  words: number;
  source: 'this device' | 'synced';
}

function groupLabel(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

export function HistoryPanel(props: { page: PageRec; onClose: () => void; onPreview: (body: string | null) => void }) {
  const [versions, setVersions] = useState<Version[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const id = props.page.id;
  useEffect(() => {
    let alive = true;
    void (async () => {
      await snapshotNow(id);
      const local: Version[] = (await localVersions(id)).map((v) => ({ at: v.at, body: v.body, words: v.words, source: 'this device' }));
      let remote: Version[] = [];
      if (apiBase() && !props.page.data.locked) {
        try {
          const res = await api(`/api/pages/${id}/versions`);
          if (res.ok) remote = ((await res.json()).versions as Array<{ at: number; body: string; words: number }>).map((v) => ({ ...v, source: 'synced' }));
        } catch {
          /* offline: local history only */
        }
      }
      const seen = new Set<string>();
      const all = [...local, ...remote]
        .sort((a, b) => b.at - a.at)
        .filter((v) => (seen.has(v.body) ? false : (seen.add(v.body), true)));
      if (alive) setVersions(all);
    })();
    return () => {
      alive = false;
      props.onPreview(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const current = props.page.data.body;
  const groups = new Map<string, Array<{ v: Version; i: number }>>();
  versions.forEach((v, i) => {
    const g = groupLabel(v.at);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push({ v, i });
  });

  const restore = async () => {
    if (sel === null) return;
    const before = current;
    await savePageBody(id, versions[sel].body);
    setSel(null);
    props.onPreview(null);
    toast('Version restored', { label: 'Undo', run: () => void savePageBody(id, before) });
  };

  return (
    <aside className="side-panel" aria-label="Version history">
      <div className="panel-head">
        <h2>History</h2>
        <button className="icon-btn" onClick={props.onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="panel-body">
        {props.page.data.locked && <p className="muted small">History is not kept for locked pages, so their text never sits unencrypted on disk.</p>}
        <button className={`version ${sel === null ? 'active' : ''}`} onClick={() => (setSel(null), props.onPreview(null))}>
          <span>Current version</span>
          <span className="muted">{countWords(current)} words</span>
        </button>
        {[...groups.entries()].map(([g, items]) => (
          <section key={g}>
            <h3>{g}</h3>
            {items.map(({ v, i }) => {
              const prev = versions[i + 1];
              const delta = prev ? v.words - prev.words : v.words;
              return (
                <button key={i} className={`version ${sel === i ? 'active' : ''}`} onClick={() => (setSel(i), props.onPreview(v.body))}>
                  <span>{new Date(v.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                  <span className={delta >= 0 ? 'plus' : 'minus'}>
                    {delta >= 0 ? '+' : '−'}
                    {Math.abs(delta)} words
                  </span>
                  <span className="muted small">{v.source}</span>
                </button>
              );
            })}
          </section>
        ))}
        {versions.length === 0 && <p className="muted small">Edits are saved here automatically as you write.</p>}
      </div>
      {sel !== null && (
        <div className="panel-foot">
          <button className="btn primary" onClick={restore}>
            Keep this version
          </button>
        </div>
      )}
    </aside>
  );
}

// ---------- share ----------

export function SharePanel(props: { page: PageRec; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<{ name: string; handle: string } | null>(null);
  const slug = props.page.data.shareSlug;
  const base = apiBase();
  useEffect(() => {
    if (!base) return;
    api('/api/profile')
      .then((r) => (r.ok ? r.json() : null))
      .then(setProfile)
      .catch(() => {});
  }, [base]);
  const url = slug ? `${base}${profile?.handle ? `/@${profile.handle}` : '/s'}/${slug}` : '';

  const create = async () => {
    setBusy(true);
    try {
      const { syncNow } = await import('../lib/sync');
      await syncNow();
      const res = await api('/api/shares', { method: 'POST', body: JSON.stringify({ pageId: props.page.id }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not create the link');
      await updatePage(props.page.id, { shareSlug: json.slug, updatedAt: props.page.data.updatedAt });
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!slug) return;
    await api(`/api/shares/${slug}`, { method: 'DELETE' }).catch(() => {});
    await updatePage(props.page.id, { shareSlug: null, updatedAt: props.page.data.updatedAt });
    toast('Link removed', { label: 'Undo', run: () => void create() });
  };
  const saveProfile = async (p: { name: string; handle: string }) => {
    const res = await api('/api/profile', { method: 'PUT', body: JSON.stringify(p) });
    if (res.ok) setProfile(await res.json());
  };

  return (
    <aside className="side-panel" aria-label="Share">
      <div className="panel-head">
        <h2>Share</h2>
        <button className="icon-btn" onClick={props.onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="panel-body">
        {!base ? (
          <p className="muted">Sharing needs your sync server. Add it in Sync and data (⚙ at the bottom of the sidebar).</p>
        ) : props.page.data.locked ? (
          <p className="muted">Locked pages can't be shared.</p>
        ) : (
          <>
            <p>Create a link anyone can read. It shows the page as it is now and stays up to date as you write.</p>
            {profile && (
              <div className="author">
                <span className="avatar">{(profile.name || profile.handle || '?')[0]?.toUpperCase()}</span>
                <input placeholder="Add your name" defaultValue={profile.name} onBlur={(e) => void saveProfile({ ...profile, name: e.target.value })} />
                <input placeholder="handle" defaultValue={profile.handle} onBlur={(e) => void saveProfile({ ...profile, handle: e.target.value })} aria-label="Handle" />
              </div>
            )}
            {slug ? (
              <>
                <div className="share-url">
                  <input readOnly value={url} onFocus={(e) => e.target.select()} />
                  <button className="btn" onClick={() => void navigator.clipboard.writeText(url).then(() => toast('Link copied'))}>
                    Copy
                  </button>
                </div>
                <div className="row-gap">
                  <a className="btn" href={url} target="_blank" rel="noreferrer">
                    Open
                  </a>
                  <button className="btn danger" onClick={remove}>
                    Remove link
                  </button>
                </div>
              </>
            ) : (
              <button className="btn primary wide" disabled={busy} onClick={create}>
                {busy ? 'Creating…' : 'Create link'}
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

// ---------- conflict view ----------

export function ConflictView(props: { page: PageRec; onClose: () => void; onOpenPage: (id: string) => void }) {
  const c = props.page.conflict!;
  const mine = props.page.data.body;
  const theirs = (c.theirs as PageData).body;
  const base = (c.base as PageData | null)?.body ?? '';
  const [manual, setManual] = useState<string | null>(null);
  const diff = useMemo(() => diffLines(theirs, mine), [theirs, mine]);
  const reason =
    c.reason === 'deleted-remotely'
      ? 'You edited this page here while it was deleted on another device.'
      : c.reason === 'deleted-locally'
        ? 'You deleted this page here while it was edited on another device.'
        : 'This page was changed here and on another device at the same time, in the same place.';

  const done = (msg: string) => {
    toast(msg);
    props.onClose();
  };

  return (
    <Dialog title="Sync conflict" onClose={props.onClose} wide className="conflict-dialog">
      <p>{reason} Nothing was overwritten. Choose what to keep.</p>
      {manual === null ? (
        <>
          <div className="diff-legend">
            <span className="del-sample">Other device</span>
            <span className="add-sample">This device</span>
          </div>
          <div className="diff" aria-label="Differences">
            {diff.map((op, i) =>
              op.lines.map((l, j) => (
                <div key={`${i}-${j}`} className={`diff-line ${op.type}`}>
                  <span className="diff-mark">{op.type === 'add' ? '+' : op.type === 'del' ? '−' : ' '}</span>
                  {l || ' '}
                </div>
              )),
            )}
          </div>
          <div className="dialog-actions spread">
            <button className="btn" onClick={() => void resolve(props.page.id, { keep: 'theirs' }).then(() => done('Kept the other device’s version'))}>
              Keep theirs
            </button>
            <button className="btn" onClick={() => void resolve(props.page.id, { keep: 'both' }).then((id) => (done('Kept both: your version is a new page'), id && props.onOpenPage(id)))}>
              Keep both
            </button>
            <button className="btn" onClick={() => setManual(conflictMarkers(merge3(base, mine, theirs)))}>
              Merge by hand
            </button>
            <button className="btn primary" onClick={() => void resolve(props.page.id, { keep: 'mine' }).then(() => done('Kept your version'))}>
              Keep mine
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted small">Edit the text, keep what you want between the markers, and remove the marker lines.</p>
          <textarea className="merge-area" value={manual} onChange={(e) => setManual(e.target.value)} />
          <div className="dialog-actions">
            <button className="btn" onClick={() => setManual(null)}>
              Back
            </button>
            <button
              className="btn primary"
              disabled={/^(<{7}|={7}|>{7})/m.test(manual)}
              onClick={() => void resolve(props.page.id, { keep: 'manual', data: { ...props.page.data, body: manual } }).then(() => done('Merged'))}
            >
              Save merged page
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

// ---------- smart folder editor ----------

export function SmartFolderDialog(props: { smart: SmartRec | null; folders: FolderRec[]; onClose: () => void; onSaved: (id: string) => void }) {
  const d: Partial<SmartFolderData> = props.smart?.data ?? {};
  const [name, setName] = useState(d.name ?? '');
  const [tags, setTags] = useState((d.tags ?? []).map((t) => '#' + t).join(' '));
  const [folderId, setFolderId] = useState(d.folderId ?? '');
  const [days, setDays] = useState(String(d.editedWithinDays ?? 0));
  const [text, setText] = useState(d.text ?? '');
  return (
    <Dialog title={props.smart ? 'Edit smart folder' : 'New smart folder'} onClose={props.onClose} small>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const id = await saveSmartFolder(props.smart?.id ?? null, {
            name: name.trim() || 'Smart folder',
            tags: tags.split(/[\s,]+/).map((t) => t.replace(/^#/, '').toLowerCase()).filter(Boolean),
            folderId: folderId || null,
            editedWithinDays: Number(days) || 0,
            text: text.trim(),
          });
          props.onSaved(id);
          props.onClose();
        }}
      >
        <label className="field">
          <span>Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. This week at work" />
        </label>
        <label className="field">
          <span>Tags (all must match)</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="#work #urgent" />
        </label>
        <label className="field">
          <span>Folder</span>
          <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">Any folder</option>
            {props.folders.filter((f) => !f.data.deletedAt).map((f) => (
              <option key={f.id} value={f.id}>
                {f.data.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Edited</span>
          <select value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="0">Any time</option>
            <option value="1">Today</option>
            <option value="7">In the last 7 days</option>
            <option value="30">In the last 30 days</option>
            <option value="365">In the last year</option>
          </select>
        </label>
        <label className="field">
          <span>Contains text</span>
          <input value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" type="submit">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------- preview ----------

export function Preview(props: { body: string; onOpenPage: (id: string) => void; label?: string }) {
  const html = useMemo(() => renderMarkdown(props.body), [props.body]);
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (el) void hydrateFiles(el);
  }, [el, html]);
  return (
    <article
      ref={setEl}
      className="preview prose"
      aria-label={props.label ?? 'Preview'}
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest('a');
        if (a?.dataset.page) {
          e.preventDefault();
          props.onOpenPage(a.dataset.page);
        }
      }}
    />
  );
}

export function pageTitleFromBody(b: string) {
  return titleOf(b) || 'Untitled';
}
