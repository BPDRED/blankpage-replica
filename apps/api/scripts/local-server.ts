/**
 * Run the sync API on your own computer, with no Cloudflare account:
 *   npm run local -w apps/api
 * Data is kept in apps/api/.local/ (SQLite database + uploaded files).
 * Set SYNC_TOKEN to require a token; otherwise anyone on this machine can use it.
 */
import { serve } from '@hono/node-server';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app';
import { folderBucket, sqliteD1 } from '../src/node-shims';

const here = dirname(fileURLToPath(import.meta.url));
const migDir = join(here, '..', 'migrations');
const migrations = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(join(migDir, f), 'utf8'));
const dataDir = process.env.DATA_DIR ?? join(here, '..', '.local');
const env = {
  DB: sqliteD1(join(dataDir, 'db.sqlite'), migrations),
  FILES: folderBucket(join(dataDir, 'files')),
  SYNC_TOKEN: process.env.SYNC_TOKEN,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://localhost:4173,capacitor://localhost,https://localhost,tauri://localhost,http://tauri.localhost',
  DEV_OPEN: process.env.SYNC_TOKEN ? '0' : '1',
};
const app = createApp();
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: (req) => app.fetch(req, env), port }, () => {
  console.log(`Sync server on http://localhost:${port}  (data in ${dataDir})`);
  if (!process.env.SYNC_TOKEN) console.log('No SYNC_TOKEN set: the server accepts any request from this machine.');
});
