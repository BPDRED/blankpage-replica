import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { countWords, handlePull, handlePush, titleOf, type Kind, type PageData, type PushRequest } from '@bp/core';
import { D1Store } from './d1store';
import type { Env } from './env';
import { renderSharePage } from './share';

const KINDS: Kind[] = ['page', 'folder', 'smartFolder'];
const MAX_FILE = 25 * 1024 * 1024;

type AppEnv = { Bindings: Env };

function randomSlug(len = 10) {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => abc[b % abc.length]).join('');
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function createApp() {
  const app = new Hono<AppEnv>();

  app.use('/api/*', async (c, next) => {
    const allowed = (c.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return cors({
      origin: (origin) => (allowed.includes(origin) ? origin : null),
      allowHeaders: ['Authorization', 'Content-Type', 'X-File-Name'],
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      maxAge: 600,
      credentials: true,
    })(c, next);
  });

  // Auth: a bearer token (native apps, local server) or Cloudflare Access (browser).
  app.use('/api/*', async (c, next) => {
    if (c.req.method === 'OPTIONS' || c.req.path === '/api/health') return next();
    if (c.env.DEV_OPEN === '1') return next();
    const token = c.env.SYNC_TOKEN;
    const auth = c.req.header('Authorization') ?? '';
    if (token && auth.startsWith('Bearer ') && timingSafeEqual(auth.slice(7), token)) return next();
    const email = (c.req.header('Cf-Access-Authenticated-User-Email') ?? '').toLowerCase();
    const allowedEmails = (c.env.ALLOWED_EMAILS ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
    if (email && allowedEmails.includes(email)) return next();
    return c.json({ error: 'unauthorized' }, 401);
  });

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.post('/api/sync/push', async (c) => {
    const req = await c.req.json<PushRequest>().catch(() => null);
    if (!req || typeof req.deviceId !== 'string' || !Array.isArray(req.changes) || req.changes.length > 500)
      return c.json({ error: 'bad request' }, 400);
    for (const ch of req.changes) {
      if (!KINDS.includes(ch.kind) || typeof ch.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(ch.id) || typeof ch.baseRev !== 'number' || !ch.data || typeof ch.data !== 'object')
        return c.json({ error: 'bad change' }, 400);
    }
    return c.json(await handlePush(new D1Store(c.env.DB), req));
  });

  app.get('/api/sync/pull', async (c) => {
    const cursor = Number(c.req.query('cursor') ?? 0) || 0;
    const limit = Number(c.req.query('limit') ?? 500) || 500;
    return c.json(await handlePull(new D1Store(c.env.DB), cursor, limit));
  });

  // Server-side version history of a page.
  app.get('/api/pages/:id/versions', async (c) => {
    const { results } = await c.env.DB.prepare(
      'SELECT rev, body, device_id, created_at FROM page_versions WHERE page_id = ? ORDER BY rev DESC LIMIT 200',
    )
      .bind(c.req.param('id'))
      .all<{ rev: number; body: string; device_id: string; created_at: number }>();
    return c.json({ versions: results.map((r) => ({ rev: r.rev, at: r.created_at, deviceId: r.device_id, words: countWords(r.body), body: r.body })) });
  });

  // Images and attachments, stored in R2.
  app.post('/api/files', async (c) => {
    const len = Number(c.req.header('Content-Length') ?? 0);
    if (len > MAX_FILE) return c.json({ error: 'file too large' }, 413);
    const buf = await c.req.arrayBuffer();
    if (buf.byteLength > MAX_FILE) return c.json({ error: 'file too large' }, 413);
    const id = c.req.query('id') && /^[A-Za-z0-9_-]{8,64}$/.test(c.req.query('id')!) ? c.req.query('id')! : crypto.randomUUID();
    const type = c.req.header('Content-Type') || 'application/octet-stream';
    const name = decodeURIComponent(c.req.header('X-File-Name') ?? 'file').slice(0, 200);
    await c.env.FILES.put(`files/${id}`, buf, { httpMetadata: { contentType: type } });
    await c.env.DB.prepare('INSERT OR REPLACE INTO files (id, name, type, size, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id, name, type, buf.byteLength, Date.now())
      .run();
    return c.json({ id, name, type, size: buf.byteLength });
  });

  app.get('/api/files/:id', async (c) => {
    const obj = await c.env.FILES.get(`files/${c.req.param('id')}`);
    if (!obj) return c.json({ error: 'not found' }, 404);
    return new Response(obj.body, {
      headers: { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' },
    });
  });

  // Profile for share pages.
  app.get('/api/profile', async (c) => c.json(await c.env.DB.prepare('SELECT name, handle FROM profile WHERE id = 1').first()));
  app.put('/api/profile', async (c) => {
    const b = await c.req.json<{ name?: string; handle?: string }>().catch(() => ({}) as { name?: string; handle?: string });
    const handle = (b.handle ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30);
    const name = (b.name ?? '').slice(0, 80);
    await c.env.DB.prepare('UPDATE profile SET name = ?, handle = ? WHERE id = 1').bind(name, handle).run();
    return c.json({ name, handle });
  });

  // Public share links.
  app.post('/api/shares', async (c) => {
    const { pageId } = await c.req.json<{ pageId: string }>();
    const rec = await new D1Store(c.env.DB).get('page', pageId);
    if (!rec) return c.json({ error: 'sync the page first' }, 404);
    if ((rec.data as PageData).locked) return c.json({ error: 'locked pages cannot be shared' }, 400);
    const existing = await c.env.DB.prepare('SELECT slug FROM shares WHERE page_id = ?').bind(pageId).first<{ slug: string }>();
    const slug = existing?.slug ?? randomSlug();
    if (!existing) await c.env.DB.prepare('INSERT INTO shares (slug, page_id, created_at) VALUES (?, ?, ?)').bind(slug, pageId, Date.now()).run();
    return c.json({ slug });
  });
  app.delete('/api/shares/:slug', async (c) => {
    await c.env.DB.prepare('DELETE FROM shares WHERE slug = ?').bind(c.req.param('slug')).run();
    return c.json({ ok: true });
  });

  // Export everything (the app zips it).
  app.get('/api/export', async (c) => {
    const { results } = await c.env.DB.prepare('SELECT kind, id, rev, data FROM records').all<{ kind: string; id: string; rev: number; data: string }>();
    return c.json({ records: results.map((r) => ({ ...r, data: JSON.parse(r.data) })) });
  });

  // ---- Public, read-only pages ----
  async function loadShare(env: Env, slug: string) {
    const share = await env.DB.prepare('SELECT page_id FROM shares WHERE slug = ?').bind(slug).first<{ page_id: string }>();
    if (!share) return null;
    const rec = await new D1Store(env.DB).get('page', share.page_id);
    if (!rec) return null;
    const page = rec.data as PageData;
    if (page.locked || page.deletedAt || page.purgedAt) return null;
    const profile = await env.DB.prepare('SELECT name, handle FROM profile WHERE id = 1').first<{ name: string; handle: string }>();
    return { page, profile };
  }

  const sharePage = async (c: import('hono').Context<AppEnv>, slug: string, base: string) => {
    const s = await loadShare(c.env, slug.replace(/\.(md|txt)$/, ''));
    if (!s) return c.text('Not found', 404);
    if (slug.endsWith('.md'))
      return c.body(s.page.body, 200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(titleOf(s.page.body) || 'page')}.md"`,
      });
    const author = s.profile?.name || (s.profile?.handle ? `@${s.profile.handle}` : '');
    return c.html(renderSharePage({ body: s.page.body, author, slug, base }));
  };

  app.get('/s/:slug', (c) => sharePage(c, c.req.param('slug'), `/s/${c.req.param('slug').replace(/\.md$/, '')}`));
  app.get('/:at{@[a-z0-9_-]+}/:slug', (c) => sharePage(c, c.req.param('slug'), `/${c.req.param('at')}/${c.req.param('slug').replace(/\.md$/, '')}`));

  const shareFile = async (c: import('hono').Context<AppEnv>, slug: string, fileId: string) => {
    const s = await loadShare(c.env, slug);
    if (!s || !s.page.body.includes(`file:${fileId}`)) return c.text('Not found', 404);
    const obj = await c.env.FILES.get(`files/${fileId}`);
    if (!obj) return c.text('Not found', 404);
    return new Response(obj.body, { headers: { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream' } });
  };
  app.get('/s/:slug/files/:file', (c) => shareFile(c, c.req.param('slug'), c.req.param('file')));
  app.get('/:at{@[a-z0-9_-]+}/:slug/files/:file', (c) => shareFile(c, c.req.param('slug'), c.req.param('file')));

  return app;
}

/** Nightly backup: all records as one JSON file in R2 (kept 30 days). */
export async function backup(env: Env, now = new Date()) {
  const { results } = await env.DB.prepare('SELECT kind, id, rev, data, seq FROM records ORDER BY seq').all();
  const day = now.toISOString().slice(0, 10);
  await env.FILES.put(`backups/${day}.json`, JSON.stringify({ at: now.toISOString(), records: results }), {
    httpMetadata: { contentType: 'application/json' },
  });
  const old = new Date(now.getTime() - 31 * 86_400_000).toISOString().slice(0, 10);
  await env.FILES.delete(`backups/${old}.json`);
}
