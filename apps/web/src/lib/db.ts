import Dexie, { type Table } from 'dexie';
import type { Kind, LocalRecord, LocalStore } from '@bp/core';

/** Stored shape: LocalRecord plus a numeric dirty flag and a compound key (IndexedDB can't index booleans). */
export interface StoredRecord extends LocalRecord {
  key: string;
  d: 0 | 1;
}

export interface LocalVersion {
  vid?: number;
  pageId: string;
  at: number;
  body: string;
  words: number;
}

export interface StoredFile {
  id: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  /** 0 = waiting to upload to the sync server. */
  uploaded: 0 | 1;
  createdAt: number;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

class PageDB extends Dexie {
  records!: Table<StoredRecord, string>;
  versions!: Table<LocalVersion, number>;
  files!: Table<StoredFile, string>;
  meta!: Table<MetaRow, string>;
  constructor(name = 'blankpage') {
    super(name);
    this.version(1).stores({
      records: 'key, kind, d',
      versions: '++vid, pageId, at, [pageId+at]',
      files: 'id, uploaded',
      meta: 'key',
    });
  }
}

export let db = new PageDB();

/** Tests use a fresh database each time. */
export function resetDbForTests(name: string) {
  db = new PageDB(name);
  return db;
}

export const recKey = (kind: Kind, id: string) => `${kind}:${id}`;

function toStored(rec: LocalRecord): StoredRecord {
  return { ...rec, key: recKey(rec.kind, rec.id), d: rec.dirty ? 1 : 0 };
}
function fromStored(s: StoredRecord | undefined): LocalRecord | undefined {
  if (!s) return undefined;
  const { key: _k, d: _d, ...rec } = s;
  return rec;
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return row ? (row.value as T) : fallback;
}
export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}

/** LocalStore for the sync engine, backed by IndexedDB. */
export const dexieStore: LocalStore = {
  async get(kind, id) {
    return fromStored(await db.records.get(recKey(kind, id)));
  },
  async put(rec) {
    await db.records.put(toStored(rec));
  },
  async dirty() {
    // A blank page that was never synced stays on this device (it is cleaned up later),
    // so opening the app on a new device doesn't send "Untitled" pages everywhere.
    return (await db.records.where('d').equals(1).toArray())
      .filter((s) => !(s.kind === 'page' && s.rev === 0 && !(s.data as { body: string }).body.replace(/&nbsp;/g, '').trim() && !(s.data as { deletedAt: unknown }).deletedAt))
      .map((s) => fromStored(s)!);
  },
  getCursor: () => getMeta('cursor', 0),
  setCursor: (c) => setMeta('cursor', c),
};

export async function deviceId(): Promise<string> {
  let id = await getMeta<string | null>('deviceId', null);
  if (!id) {
    id = newId();
    await setMeta('deviceId', id);
  }
  return id;
}

export function newId(): string {
  // URL-safe, sortable-ish id.
  const t = Date.now().toString(36);
  const r = crypto.getRandomValues(new Uint8Array(10));
  return t + [...r].map((b) => (b % 36).toString(36)).join('');
}

export function asRecord(s: StoredRecord): LocalRecord {
  return fromStored(s)!;
}
