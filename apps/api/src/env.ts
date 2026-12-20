/** Minimal binding types so the same code runs on Workers (D1, R2) and on the local Node server. */
export interface D1Like {
  prepare(sql: string): D1StatementLike;
  batch?(stmts: D1StatementLike[]): Promise<unknown[]>;
}
export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface BucketObjectLike {
  body: ReadableStream | null;
  httpMetadata?: { contentType?: string };
}
export interface BucketLike {
  put(key: string, value: ArrayBuffer | ReadableStream | string, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<BucketObjectLike | null>;
  delete(key: string): Promise<void>;
}
export interface Env {
  DB: D1Like;
  FILES: BucketLike;
  SYNC_TOKEN?: string;
  ALLOWED_EMAILS?: string;
  ALLOWED_ORIGINS?: string;
  /** "1" only for the local dev server: no auth. */
  DEV_OPEN?: string;
}
