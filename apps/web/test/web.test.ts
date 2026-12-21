import { describe, expect, it, beforeEach } from 'vitest';
import { handlePull, handlePush, MemoryServerStore, SyncEngine, newPage, type Transport } from '@bp/core';
import { dexieStore, resetDbForTests, db } from '../src/lib/db';
import { renderMarkdown } from '../src/lib/render';
import { matches } from '../src/lib/shortcuts';
import {
  createFolder,
  createPage,
  deleteFolder,
  getPage,
  isInside,
  allFolders,
  movePages,
  renamePage,
  savePageBody,
  localVersions,
  lockPage,
  unlockForSession,
  forgetUnlocked,
  purgePage,
  importFiles,
} from '../src/lib/actions';

let n = 0;
beforeEach(() => {
  resetDbForTests(`test-${++n}`);
});

const transport = (server: MemoryServerStore): Transport => ({
  push: (r) => handlePush(server, structuredClone(r)),
  pull: (c) => handlePull(server, c, 100),
});

describe('IndexedDB store + sync engine', () => {
  it('syncs pages between two browser databases and keeps conflicts', async () => {
    const server = new MemoryServerStore();
    const id = await createPage({ body: 'Title\n\nline' });
    await new SyncEngine(dexieStore, transport(server), 'A').sync();
    expect((await getPage(id))!.dirty).toBe(false);

    const dbA = db;
    resetDbForTests(`test-${++n}`);
    await new SyncEngine(dexieStore, transport(server), 'B').sync();
    expect((await getPage(id))!.data.body).toBe('Title\n\nline');
    await savePageBody(id, 'Title\n\nline from B');
    const dbB = db;

    // Back to A: edit the same line, then sync both.
    (await import('../src/lib/db')).resetDbForTests(dbA.name);
    await savePageBody(id, 'Title\n\nline from A');
    await new SyncEngine(dexieStore, transport(server), 'A').sync();
    (await import('../src/lib/db')).resetDbForTests(dbB.name);
    const r = await new SyncEngine(dexieStore, transport(server), 'B').sync();
    expect(r.conflicts).toBe(1);
    const p = (await getPage(id))!;
    expect(p.data.body).toBe('Title\n\nline from B');
    expect(p.conflict?.reason).toBe('edit');
  });

  it('does not push blank pages that were never synced', async () => {
    const server = new MemoryServerStore();
    await createPage({ body: '' });
    await createPage({ body: 'Real' });
    await new SyncEngine(dexieStore, transport(server), 'A').sync();
    expect(server.all()).toHaveLength(1);
  });
});

describe('pages and folders', () => {
  it('renames by changing the first line and keeps the heading marker', async () => {
    const id = await createPage({ body: '# Old\n\ntext' });
    await renamePage(id, 'New');
    expect((await getPage(id))!.data.body).toBe('# New\n\ntext');
  });

  it('nests folders, refuses cycles and trashes pages with a deleted folder', async () => {
    const a = await createFolder('A');
    const b = await createFolder('B', a);
    const folders = await allFolders();
    expect(isInside(folders, b, a)).toBe(true);
    expect(isInside(folders, a, b)).toBe(false);
    const p = await createPage({ body: 'x' });
    await movePages([p], b);
    await deleteFolder(a);
    expect((await getPage(p))!.data.deletedAt).not.toBeNull();
    expect((await allFolders()).every((f) => f.data.deletedAt)).toBe(true);
  });

  it('keeps local version history while typing', async () => {
    const id = await createPage({ body: 'one' });
    await savePageBody(id, 'one two');
    await savePageBody(id, 'one two three');
    const v = await localVersions(id);
    expect(v.length).toBeGreaterThanOrEqual(2);
    expect(v[0].body).toBe('one two three');
  });

  it('locks a page with encryption and unlocks it', async () => {
    const id = await createPage({ body: '# Secret\n\nhidden words' });
    await lockPage(id, 'pw');
    const p = (await getPage(id))!;
    expect(p.data.locked).toBe(true);
    expect(p.data.body).not.toContain('hidden words');
    expect(await localVersions(id)).toHaveLength(0);
    forgetUnlocked();
    expect(await unlockForSession(id, 'pw')).toContain('hidden words');
  });

  it('deleting forever leaves an empty tombstone', async () => {
    const id = await createPage({ body: 'bye' });
    await purgePage(id);
    const p = (await getPage(id))!;
    expect(p.data.purgedAt).not.toBeNull();
    expect(p.data.body).toBe('');
  });

  it('imports Markdown files and uses the file name when there is no text for a title', async () => {
    const file = (name: string, text: string) => Object.assign(new File([text], name, { type: 'text/markdown' }), { text: async () => text });
    const [a, b] = await importFiles([file('Plain.md', 'just text'), file('My note.md', '\n\n')], null);
    expect((await getPage(a))!.data.body).toBe('just text');
    expect((await getPage(b))!.data.body).toBe('# My note\n\n\n\n');
  });
});

describe('rendering', () => {
  it('escapes raw HTML and unsafe links, renders tasks, page links and file images', () => {
    const html = renderMarkdown('<script>x</script>\n\n- [x] done\n\n[a](javascript:alert(1)) [p](page:abc) ![i](file:f1) <u>u</u>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('type="checkbox" disabled checked');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('data-page="abc"');
    expect(html).toContain('data-file="f1"');
    expect(html).toContain('<u>u</u>');
  });
});

describe('shortcuts', () => {
  it('matches Ctrl/Cmd combos', () => {
    const e = new KeyboardEvent('keydown', { key: 'O', ctrlKey: true, shiftKey: true, code: 'KeyO' });
    expect(matches(e, 'mod+shift+o')).toBe(true);
    expect(matches(e, 'mod+o')).toBe(false);
  });
});

export { newPage };
