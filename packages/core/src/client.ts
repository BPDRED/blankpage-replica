import { mergeRecord } from './merge';
import type { AnyData, Kind, LocalRecord, PageData, ServerRecord } from './model';
import type { PushChange, Transport } from './protocol';

/** Device-side storage used by the sync engine (Dexie in the app, memory in tests). */
export interface LocalStore {
  get(kind: Kind, id: string): Promise<LocalRecord | undefined>;
  put(rec: LocalRecord): Promise<void>;
  /** Records with local changes waiting to be pushed. */
  dirty(): Promise<LocalRecord[]>;
  getCursor(): Promise<number>;
  setCursor(cursor: number): Promise<void>;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  merged: number;
  conflicts: number;
}

export type ConflictChoice =
  | { keep: 'mine' }
  | { keep: 'theirs' }
  /** Keep theirs on this page and save ours as a new page with `newId`. */
  | { keep: 'both'; newId: string }
  /** A hand-merged copy. */
  | { keep: 'manual'; data: AnyData };

function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Apply a local edit. Every write goes to local storage first and marks the
 * record dirty, so it waits in the outbox until the next sync.
 */
export async function localWrite<D extends AnyData>(
  store: LocalStore,
  kind: Kind,
  id: string,
  update: (current: D | undefined) => D,
): Promise<LocalRecord<D>> {
  const cur = (await store.get(kind, id)) as LocalRecord<D> | undefined;
  const data = update(cur?.data);
  const rec: LocalRecord<D> = cur
    ? { ...cur, data, dirty: true }
    : { kind, id, rev: 0, data, base: null, dirty: true, conflict: null };
  await store.put(rec as LocalRecord);
  return rec;
}

export class SyncEngine {
  constructor(
    private store: LocalStore,
    private transport: Transport,
    private deviceId: string,
    private now: () => number = () => Date.now(),
  ) {}

  /** Push the outbox, then pull everything new. Safe to call repeatedly. */
  async sync(): Promise<SyncResult> {
    const result: SyncResult = { pushed: 0, pulled: 0, merged: 0, conflicts: 0 };
    for (let round = 0; round < 4; round++) {
      const pushedNow = await this.pushOnce(result);
      await this.pullAll(result);
      const pending = (await this.store.dirty()).filter((r) => !r.conflict);
      if (!pending.length || (pushedNow === 0 && round > 0)) break;
    }
    return result;
  }

  private async pushOnce(result: SyncResult): Promise<number> {
    const outbox = (await this.store.dirty()).filter((r) => !r.conflict);
    if (!outbox.length) return 0;
    const changes: PushChange[] = outbox.map((r) => ({ kind: r.kind, id: r.id, baseRev: r.rev, data: r.data }));
    const sent = new Map(changes.map((c) => [`${c.kind}:${c.id}`, c.data]));
    const res = await this.transport.push({ deviceId: this.deviceId, changes });
    let accepted = 0;
    for (const r of res.results) {
      const local = await this.store.get(r.kind, r.id);
      if (!local) continue;
      if (r.status === 'accepted') {
        const sentData = sent.get(`${r.kind}:${r.id}`)!;
        // The user may have kept typing while the push was in flight.
        const stillDirty = !same(local.data, sentData);
        await this.store.put({ ...local, rev: r.rev, base: sentData, dirty: stillDirty });
        accepted++;
        result.pushed++;
      } else {
        await this.reconcile(local, r.current, result);
      }
    }
    return accepted;
  }

  private async pullAll(result: SyncResult) {
    let cursor = await this.store.getCursor();
    for (let i = 0; i < 1000; i++) {
      const page = await this.transport.pull(cursor);
      for (const rec of page.records) {
        const local = await this.store.get(rec.kind, rec.id);
        if (!local) {
          await this.store.put({ kind: rec.kind, id: rec.id, rev: rec.rev, data: rec.data, base: rec.data, dirty: false, conflict: null });
          result.pulled++;
        } else if (local.rev >= rec.rev) {
          // Already have it (usually our own push).
        } else if (!local.dirty && !local.conflict) {
          await this.store.put({ ...local, rev: rec.rev, data: rec.data, base: rec.data, dirty: false });
          result.pulled++;
        } else {
          await this.reconcile(local, rec, result);
          result.pulled++;
        }
      }
      cursor = page.cursor;
      await this.store.setCursor(cursor);
      if (!page.more) break;
    }
  }

  /** Our copy changed and the server has a newer one: merge, or keep both and flag a conflict. */
  private async reconcile(local: LocalRecord, server: ServerRecord, result: SyncResult) {
    if (local.conflict) {
      // Still unresolved: refresh "theirs" so the conflict view shows the latest copy.
      await this.store.put({ ...local, conflict: { ...local.conflict, theirs: server.data, theirsRev: server.rev } });
      return;
    }
    if (!local.dirty) {
      await this.store.put({ ...local, rev: server.rev, data: server.data, base: server.data, conflict: null });
      return;
    }
    const m = mergeRecord(local.kind, local.base, local.data, server.data);
    if (m.conflict) {
      result.conflicts++;
      await this.store.put({
        ...local,
        dirty: true,
        conflict: { reason: m.conflict, theirs: server.data, theirsRev: server.rev, base: local.base, detectedAt: this.now() },
      });
      return;
    }
    result.merged++;
    await this.store.put({
      ...local,
      rev: server.rev,
      base: server.data,
      data: m.merged,
      dirty: !same(m.merged, server.data),
      conflict: null,
    });
  }
}

/** Resolve a conflict. The result is pushed on the next sync. */
export async function resolveConflict(store: LocalStore, kind: Kind, id: string, choice: ConflictChoice, now = Date.now()) {
  const rec = await store.get(kind, id);
  if (!rec || !rec.conflict) return;
  const c = rec.conflict;
  const base = { ...rec, rev: c.theirsRev, base: c.theirs, conflict: null };
  switch (choice.keep) {
    case 'mine': {
      const data = { ...rec.data, updatedAt: now } as AnyData;
      // Keeping a page we deleted while it was edited elsewhere still deletes it;
      // keeping our edit of a page deleted elsewhere restores it.
      if (c.reason === 'deleted-remotely' && kind === 'page') {
        (data as PageData).deletedAt = null;
        (data as PageData).purgedAt = null;
      }
      await store.put({ ...base, data, dirty: true });
      break;
    }
    case 'theirs':
      await store.put({ ...base, data: c.theirs, dirty: false });
      break;
    case 'both': {
      await store.put({ ...base, data: c.theirs, dirty: false });
      const copy = { ...rec.data, createdAt: now, updatedAt: now, deletedAt: null, purgedAt: null, shareSlug: null } as AnyData;
      if (kind === 'page' && !(copy as PageData).locked) (copy as PageData).body = markCopy((copy as PageData).body);
      await store.put({ kind, id: choice.newId, rev: 0, data: copy, base: null, dirty: true, conflict: null });
      break;
    }
    case 'manual':
      await store.put({ ...base, data: { ...choice.data, updatedAt: now } as AnyData, dirty: true });
      break;
  }
}

/** Add "(conflict copy)" to the first line so the copy is easy to tell apart. */
export function markCopy(body: string): string {
  const lines = body.split('\n');
  const i = lines.findIndex((l) => l.trim() !== '');
  if (i < 0) return '(conflict copy)';
  lines[i] = `${lines[i]} (conflict copy)`;
  return lines.join('\n');
}

/** In-memory local store (tests). */
export class MemoryLocalStore implements LocalStore {
  records = new Map<string, LocalRecord>();
  cursor = 0;
  async get(kind: Kind, id: string) {
    const r = this.records.get(`${kind}:${id}`);
    return r ? structuredClone(r) : undefined;
  }
  async put(rec: LocalRecord) {
    this.records.set(`${rec.kind}:${rec.id}`, structuredClone(rec));
  }
  async dirty() {
    return [...this.records.values()].filter((r) => r.dirty).map((r) => structuredClone(r));
  }
  async getCursor() {
    return this.cursor;
  }
  async setCursor(c: number) {
    this.cursor = c;
  }
}
