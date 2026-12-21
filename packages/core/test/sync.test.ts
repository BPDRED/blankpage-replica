import { describe, expect, it } from 'vitest';
import { resolveConflict, type PageData, type FolderData } from '../src';
import { Device, makeServer } from './harness';

const body = (p: { data: unknown }) => (p.data as PageData).body;

describe('sync', () => {
  it('pushes a new page and pulls it on another device', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    await a.createPage('p1', 'Hello');
    await a.sync();
    expect((await a.page('p1')).dirty).toBe(false);
    expect((await a.page('p1')).rev).toBe(1);
    await b.sync();
    expect(body(await b.page('p1'))).toBe('Hello');
  });

  it('works offline and syncs when back online', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    a.online = false;
    await a.createPage('p1', 'Written offline');
    await expect(a.sync()).rejects.toThrow('offline');
    expect((await a.page('p1')).dirty).toBe(true);
    a.online = true;
    await a.sync();
    expect(server.all()).toHaveLength(1);
  });

  it('two devices offline editing different paragraphs merge automatically', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    await a.createPage('p1', 'Title\n\nOne\n\nTwo');
    await a.sync();
    await b.sync();
    a.online = b.online = false;
    await a.editPage('p1', (p) => ({ body: p.body.replace('One', 'One from A') }));
    await b.editPage('p1', (p) => ({ body: p.body.replace('Two', 'Two from B') }));
    a.online = b.online = true;
    await a.sync();
    const r = await b.sync();
    expect(r.merged).toBe(1);
    expect(r.conflicts).toBe(0);
    await a.sync();
    expect(body(await a.page('p1'))).toBe('Title\n\nOne from A\n\nTwo from B');
    expect(body(await b.page('p1'))).toBe('Title\n\nOne from A\n\nTwo from B');
    expect((await b.page('p1')).dirty).toBe(false);
  });

  it('two devices offline editing the same paragraph keep both versions and flag a conflict', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    await a.createPage('p1', 'Title\n\nShared line');
    await a.sync();
    await b.sync();
    a.online = b.online = false;
    await a.editPage('p1', () => ({ body: 'Title\n\nA version' }));
    await b.editPage('p1', () => ({ body: 'Title\n\nB version' }));
    a.online = b.online = true;
    await a.sync();
    const r = await b.sync();
    expect(r.conflicts).toBe(1);
    const pb = await b.page('p1');
    expect(body(pb)).toBe('Title\n\nB version'); // nothing overwritten
    expect((pb.conflict!.theirs as PageData).body).toBe('Title\n\nA version');
    expect(pb.conflict!.reason).toBe('edit');
    // The conflicted page is not pushed until resolved.
    await b.sync();
    expect(body((await server.get('page', 'p1'))!)).toBe('Title\n\nA version');

    await resolveConflict(b.store, 'page', 'p1', { keep: 'mine' });
    await b.sync();
    await a.sync();
    expect(body(await a.page('p1'))).toBe('Title\n\nB version');
    expect((await b.page('p1')).conflict).toBeNull();
  });

  it('resolves a conflict by keeping theirs, both, or a hand merge', async () => {
    for (const keep of ['theirs', 'both', 'manual'] as const) {
      const server = makeServer();
      const a = new Device(server, 'A');
      const b = new Device(server, 'B');
      await a.createPage('p1', 'x');
      await a.sync();
      await b.sync();
      await a.editPage('p1', () => ({ body: 'from A' }));
      await b.editPage('p1', () => ({ body: 'from B' }));
      await a.sync();
      await b.sync();
      const pb = await b.page('p1');
      const choice =
        keep === 'both'
          ? { keep, newId: 'p1-copy' }
          : keep === 'manual'
            ? { keep, data: { ...(pb.data as PageData), body: 'from A and B' } }
            : { keep };
      await resolveConflict(b.store, 'page', 'p1', choice as never);
      await b.sync();
      await a.sync();
      if (keep === 'theirs') expect(body(await a.page('p1'))).toBe('from A');
      if (keep === 'manual') expect(body(await a.page('p1'))).toBe('from A and B');
      if (keep === 'both') {
        expect(body(await a.page('p1'))).toBe('from A');
        expect(body(await a.page('p1-copy'))).toBe('from B (conflict copy)');
      }
      expect(server.all().every((r) => r.rev >= 1)).toBe(true);
    }
  });

  it('delete on one device vs edit on another is a conflict, not a silent loss', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    await a.createPage('p1', 'Keep me');
    await a.sync();
    await b.sync();
    await a.editPage('p1', () => ({ deletedAt: a.now() }));
    await b.editPage('p1', () => ({ body: 'Keep me, edited' }));
    await a.sync();
    const r = await b.sync();
    expect(r.conflicts).toBe(1);
    expect((await b.page('p1')).conflict!.reason).toBe('deleted-remotely');
    await resolveConflict(b.store, 'page', 'p1', { keep: 'mine' });
    await b.sync();
    await a.sync();
    const pa = await a.page('p1');
    expect((pa.data as PageData).deletedAt).toBeNull();
    expect(body(pa)).toBe('Keep me, edited');
  });

  it('delete vs no edit just deletes everywhere', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    await a.createPage('p1', 'Bye');
    await a.sync();
    await b.sync();
    await b.editPage('p1', () => ({ pinned: true }));
    await a.editPage('p1', () => ({ deletedAt: 123 }));
    await a.sync();
    const r = await b.sync();
    expect(r.conflicts).toBe(0);
    const pb = await b.page('p1');
    expect((pb.data as PageData).deletedAt).toBe(123);
    expect((pb.data as PageData).pinned).toBe(true);
  });

  it('local delete vs remote edit is flagged on the deleting device', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    await a.createPage('p1', 'Text');
    await a.sync();
    await b.sync();
    await a.editPage('p1', () => ({ body: 'Text edited on A' }));
    await b.editPage('p1', () => ({ deletedAt: 5 }));
    await a.sync();
    const r = await b.sync();
    expect(r.conflicts).toBe(1);
    expect((await b.page('p1')).conflict!.reason).toBe('deleted-locally');
  });

  it('folder move on one device and text edit on another merge', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    await a.createFolder('f1', 'Work');
    await a.createPage('p1', 'Notes\n\nbody');
    await a.sync();
    await b.sync();
    await a.editPage('p1', () => ({ folderId: 'f1' }));
    await b.editPage('p1', (p) => ({ body: p.body + '\n\nmore' }));
    await a.sync();
    const r = await b.sync();
    expect(r.conflicts).toBe(0);
    await a.sync();
    for (const d of [a, b]) {
      const p = (await d.page('p1')).data as PageData;
      expect(p.folderId).toBe('f1');
      expect(p.body).toBe('Notes\n\nbody\n\nmore');
    }
  });

  it('folder renames and moves sync with the rev rule', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    await a.createFolder('f1', 'Inbox');
    await a.createFolder('f2', 'Archive');
    await a.sync();
    await b.sync();
    await a.editFolder('f1', () => ({ name: 'Inbox 2026' }));
    await b.editFolder('f1', () => ({ parentId: 'f2' }));
    await a.sync();
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      const f = (await d.folder('f1')).data as FolderData;
      expect(f).toMatchObject({ name: 'Inbox 2026', parentId: 'f2' });
    }
    expect((await server.get('folder', 'f1'))!.rev).toBe(3);
  });

  it('clock skew does not decide who wins', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    b.clockOffset = -86_400_000 * 3; // three days behind
    await a.createPage('p1', 'v1');
    await a.sync();
    await b.sync();
    await b.editPage('p1', () => ({ body: 'v2 from the slow clock' }));
    await b.sync();
    await a.sync();
    expect(body(await a.page('p1'))).toBe('v2 from the slow clock');
    // And a concurrent edit is still a conflict whatever the clocks say.
    a.clockOffset = 86_400_000 * 10;
    await a.editPage('p1', () => ({ body: 'A' }));
    await b.editPage('p1', () => ({ body: 'B' }));
    await b.sync();
    expect((await a.sync()).conflicts).toBe(1);
  });

  it('keeps typing during a push without losing the newest text', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    await a.createPage('p1', 'one');
    const origPush = (a.engine as unknown as { transport: { push: Function } }).transport.push;
    (a.engine as unknown as { transport: { push: Function } }).transport.push = async (req: unknown) => {
      const res = await origPush(req);
      await a.editPage('p1', () => ({ body: 'one two' }));
      return res;
    };
    await a.sync();
    const p = await a.page('p1');
    expect(body(p)).toBe('one two');
    expect(body((await server.get('page', 'p1'))!)).toBe('one two');
    expect(p.dirty).toBe(false);
  });

  it('pulls in pages larger than one batch', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    const b = new Device(server, 'B');
    for (let i = 0; i < 7; i++) await a.createPage(`p${i}`, `page ${i}`);
    await a.sync();
    await b.sync();
    expect((await b.store.dirty()).length).toBe(0);
    expect(b.store.records.size).toBe(7);
  });

  it('records a server version for each accepted body change', async () => {
    const server = makeServer();
    const a = new Device(server, 'A');
    await a.createPage('p1', 'v1');
    await a.sync();
    await a.editPage('p1', () => ({ pinned: true }));
    await a.sync();
    await a.editPage('p1', () => ({ body: 'v2' }));
    await a.sync();
    expect(server.versions.map((v) => v.body)).toEqual(['v1', 'v2']);
  });

  it('three devices converge', async () => {
    const server = makeServer();
    const ds = ['A', 'B', 'C'].map((n) => new Device(server, n));
    await ds[0].createPage('p', 'L1\n\nL2\n\nL3');
    for (const d of ds) await d.sync();
    await ds[0].editPage('p', (p) => ({ body: p.body.replace('L1', 'L1a') }));
    await ds[1].editPage('p', (p) => ({ body: p.body.replace('L2', 'L2b') }));
    await ds[2].editPage('p', (p) => ({ body: p.body.replace('L3', 'L3c') }));
    for (let i = 0; i < 2; i++) for (const d of ds) await d.sync();
    for (const d of ds) expect(body(await d.page('p'))).toBe('L1a\n\nL2b\n\nL3c');
  });
});
