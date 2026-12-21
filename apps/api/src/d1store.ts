import type { Kind, ServerRecord, ServerStore } from '@bp/core';
import type { D1Like } from './env';

const NEXT_SEQ = '(SELECT COALESCE(MAX(seq), 0) + 1 FROM records)';

/** ServerStore over D1 (SQLite). Each write is one statement, so the rev check is atomic. */
export class D1Store implements ServerStore {
  constructor(private db: D1Like) {}

  async get(kind: Kind, id: string): Promise<ServerRecord | null> {
    const row = await this.db
      .prepare('SELECT kind, id, rev, data, seq, device_id FROM records WHERE kind = ? AND id = ?')
      .bind(kind, id)
      .first<{ kind: Kind; id: string; rev: number; data: string; seq: number; device_id: string | null }>();
    if (!row) return null;
    return { kind: row.kind, id: row.id, rev: row.rev, data: JSON.parse(row.data), seq: row.seq, deviceId: row.device_id ?? undefined };
  }

  async putIfRev(rec: ServerRecord, expectedRev: number, deviceId: string): Promise<boolean> {
    const data = JSON.stringify(rec.data);
    const now = Date.now();
    const res =
      expectedRev === 0
        ? await this.db
            .prepare(
              `INSERT INTO records (kind, id, rev, data, seq, device_id, updated_at) VALUES (?, ?, ?, ?, ${NEXT_SEQ}, ?, ?)
               ON CONFLICT (kind, id) DO NOTHING`,
            )
            .bind(rec.kind, rec.id, rec.rev, data, deviceId, now)
            .run()
        : await this.db
            .prepare(
              `UPDATE records SET rev = ?, data = ?, seq = ${NEXT_SEQ}, device_id = ?, updated_at = ?
               WHERE kind = ? AND id = ? AND rev = ?`,
            )
            .bind(rec.rev, data, deviceId, now, rec.kind, rec.id, expectedRev)
            .run();
    return res.meta.changes === 1;
  }

  async changesSince(cursor: number, limit: number) {
    const { results } = await this.db
      .prepare('SELECT kind, id, rev, data, seq, device_id FROM records WHERE seq > ? ORDER BY seq LIMIT ?')
      .bind(cursor, limit + 1)
      .all<{ kind: Kind; id: string; rev: number; data: string; seq: number; device_id: string | null }>();
    const more = results.length > limit;
    const rows = results.slice(0, limit);
    return {
      records: rows.map((r) => ({ kind: r.kind, id: r.id, rev: r.rev, data: JSON.parse(r.data), seq: r.seq, deviceId: r.device_id ?? undefined })),
      cursor: rows.length ? rows[rows.length - 1].seq : cursor,
      more,
    };
  }

  async addVersion(pageId: string, rev: number, body: string, deviceId: string, at: number) {
    await this.db
      .prepare('INSERT OR REPLACE INTO page_versions (page_id, rev, body, device_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(pageId, rev, body, deviceId, at)
      .run();
  }
}
