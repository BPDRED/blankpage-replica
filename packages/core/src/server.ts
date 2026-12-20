import type { AnyData, Kind, PageData, ServerRecord } from './model';
import type { PullResponse, PushRequest, PushResponse, PushResult } from './protocol';

/** Storage used by the sync server. Implemented over D1 in the API and in memory for tests. */
export interface ServerStore {
  get(kind: Kind, id: string): Promise<ServerRecord | null>;
  /**
   * Write `rec` only if the stored rev still equals `expectedRev` (0 = must not exist).
   * Returns false when another write won the race.
   */
  putIfRev(rec: ServerRecord, expectedRev: number, deviceId: string): Promise<boolean>;
  changesSince(cursor: number, limit: number): Promise<{ records: ServerRecord[]; cursor: number; more: boolean }>;
  addVersion?(pageId: string, rev: number, body: string, deviceId: string, at: number): Promise<void>;
}

/** Server rule: accept a change only if its baseRev equals the current rev; then bump rev. */
export async function handlePush(store: ServerStore, req: PushRequest, now = Date.now()): Promise<PushResponse> {
  const results: PushResult[] = [];
  for (const change of req.changes) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await store.get(change.kind, change.id);
      const currentRev = current?.rev ?? 0;
      if (change.baseRev !== currentRev) {
        if (current) results.push({ id: change.id, kind: change.kind, status: 'stale', current });
        else {
          // Client thinks it exists but server lost it: accept as a fresh create.
          const ok = await store.putIfRev({ kind: change.kind, id: change.id, rev: 1, data: change.data }, 0, req.deviceId);
          if (!ok) continue;
          results.push({ id: change.id, kind: change.kind, status: 'accepted', rev: 1 });
        }
        break;
      }
      const rev = currentRev + 1;
      const ok = await store.putIfRev({ kind: change.kind, id: change.id, rev, data: change.data }, currentRev, req.deviceId);
      if (!ok) continue; // lost a race; re-read and decide again
      if (change.kind === 'page' && store.addVersion) {
        const body = (change.data as PageData).body;
        const prev = current ? (current.data as PageData).body : '';
        if (body !== prev) await store.addVersion(change.id, rev, body, req.deviceId, now);
      }
      results.push({ id: change.id, kind: change.kind, status: 'accepted', rev });
      break;
    }
  }
  return { results };
}

export async function handlePull(store: ServerStore, cursor: number, limit = 500): Promise<PullResponse> {
  return store.changesSince(cursor, Math.min(Math.max(limit, 1), 1000));
}

/** In-memory server store (tests and local development without Cloudflare). */
export class MemoryServerStore implements ServerStore {
  private records = new Map<string, ServerRecord>();
  private seq = 0;
  versions: Array<{ pageId: string; rev: number; body: string; deviceId: string; at: number }> = [];

  private key(kind: Kind, id: string) {
    return `${kind}:${id}`;
  }
  async get(kind: Kind, id: string) {
    const r = this.records.get(this.key(kind, id));
    return r ? structuredClone(r) : null;
  }
  async putIfRev(rec: ServerRecord, expectedRev: number, deviceId: string) {
    const cur = this.records.get(this.key(rec.kind, rec.id));
    if ((cur?.rev ?? 0) !== expectedRev) return false;
    this.records.set(this.key(rec.kind, rec.id), { ...structuredClone(rec), seq: ++this.seq, deviceId });
    return true;
  }
  async changesSince(cursor: number, limit: number) {
    const all = [...this.records.values()].filter((r) => (r.seq ?? 0) > cursor).sort((a, b) => a.seq! - b.seq!);
    const records = all.slice(0, limit).map((r) => structuredClone(r));
    const last = records[records.length - 1];
    return { records, cursor: last ? last.seq! : cursor, more: all.length > limit };
  }
  async addVersion(pageId: string, rev: number, body: string, deviceId: string, at: number) {
    this.versions.push({ pageId, rev, body, deviceId, at });
  }
  all(): ServerRecord<AnyData>[] {
    return [...this.records.values()];
  }
}
