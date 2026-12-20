/**
 * D1 and R2 stand-ins for running the API on Node without Cloudflare:
 * node:sqlite for the database, a folder on disk for files.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { BucketLike, D1Like, D1StatementLike } from './env';

class Stmt implements D1StatementLike {
  constructor(private db: DatabaseSync, private sql: string, private params: unknown[] = []) {}
  bind(...values: unknown[]) {
    return new Stmt(this.db, this.sql, values);
  }
  private p() {
    return this.params as Array<string | number | null>;
  }
  async first<T>() {
    return (this.db.prepare(this.sql).get(...this.p()) as T) ?? null;
  }
  async all<T>() {
    return { results: this.db.prepare(this.sql).all(...this.p()) as T[] };
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.p());
    return { meta: { changes: Number(r.changes) } };
  }
}

export function sqliteD1(file: string, migrationsSql: string[]): D1Like {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  for (const sql of migrationsSql) db.exec(sql);
  return { prepare: (sql: string) => new Stmt(db, sql) };
}

export function folderBucket(root: string): BucketLike {
  const path = (key: string) => join(root, key.replace(/\.\./g, '_'));
  return {
    async put(key, value, opts) {
      const p = path(key);
      mkdirSync(dirname(p), { recursive: true });
      const buf =
        typeof value === 'string'
          ? Buffer.from(value)
          : value instanceof ArrayBuffer
            ? Buffer.from(value)
            : Buffer.from(await new Response(value).arrayBuffer());
      writeFileSync(p, buf);
      writeFileSync(p + '.meta.json', JSON.stringify(opts?.httpMetadata ?? {}));
      return {};
    },
    async get(key) {
      const p = path(key);
      if (!existsSync(p)) return null;
      const meta = existsSync(p + '.meta.json') ? JSON.parse(readFileSync(p + '.meta.json', 'utf8')) : {};
      return { body: new Response(readFileSync(p)).body, httpMetadata: meta };
    },
    async delete(key) {
      rmSync(path(key), { force: true });
      rmSync(path(key) + '.meta.json', { force: true });
    },
  };
}

export function memoryBucket(): BucketLike {
  const m = new Map<string, { buf: ArrayBuffer; type?: string }>();
  return {
    async put(key, value, opts) {
      const buf = typeof value === 'string' ? new TextEncoder().encode(value).buffer : value instanceof ArrayBuffer ? value : await new Response(value).arrayBuffer();
      m.set(key, { buf: buf as ArrayBuffer, type: opts?.httpMetadata?.contentType });
      return {};
    },
    async get(key) {
      const v = m.get(key);
      return v ? { body: new Response(v.buf).body, httpMetadata: { contentType: v.type } } : null;
    },
    async delete(key) {
      m.delete(key);
    },
  };
}
