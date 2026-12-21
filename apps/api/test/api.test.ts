import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { newPage, type PullResponse, type PushResponse } from '@bp/core';
import { backup, createApp } from '../src/app';
import { memoryBucket, sqliteD1 } from '../src/node-shims';

const migDir = join(__dirname, '..', 'migrations');
const migrations = readdirSync(migDir).sort().map((f) => readFileSync(join(migDir, f), 'utf8'));

function setup(extra: Record<string, string> = {}) {
  const env = { DB: sqliteD1(':memory:', migrations), FILES: memoryBucket(), SYNC_TOKEN: 'secret-token-0123456789', ALLOWED_ORIGINS: 'http://localhost:5173', ...extra };
  const app = createApp();
  const call = (path: string, init: RequestInit = {}, auth = true): Promise<Response> =>
    Promise.resolve(app.fetch(
      new Request(`http://x${path}`, {
        ...init,
        headers: { ...(auth ? { Authorization: 'Bearer secret-token-0123456789' } : {}), 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      }),
      env,
    ));
  return { env, call };
}

describe('api', () => {
  it('rejects calls without a token', async () => {
    const { call } = setup();
    expect((await call('/api/sync/pull', {}, false)).status).toBe(401);
    expect((await call('/api/health', {}, false)).status).toBe(200);
  });

  it('never trusts an identity header, only the token', async () => {
    const { call } = setup();
    expect((await call('/api/sync/pull', { headers: { 'Cf-Access-Authenticated-User-Email': 'me@example.com' } }, false)).status).toBe(401);
    expect((await call('/api/sync/pull', { headers: { Authorization: 'Bearer wrong-token-0123456789' } }, false)).status).toBe(401);
  });

  it('refuses everything when no token is configured', async () => {
    const { call } = setup({ SYNC_TOKEN: '' });
    expect((await call('/api/sync/pull')).status).toBe(401);
  });

  it('pushes, detects stale writes and pulls in order', async () => {
    const { call } = setup();
    const page = newPage(1, { body: 'Hello' });
    const push = (baseRev: number, body: string, deviceId = 'A') =>
      call('/api/sync/push', { method: 'POST', body: JSON.stringify({ deviceId, changes: [{ kind: 'page', id: 'p1', baseRev, data: { ...page, body } }] }) }).then(
        (r) => r.json() as Promise<PushResponse>,
      );
    expect((await push(0, 'Hello')).results[0]).toMatchObject({ status: 'accepted', rev: 1 });
    expect((await push(1, 'Hello 2')).results[0]).toMatchObject({ status: 'accepted', rev: 2 });
    const stale = (await push(1, 'old base', 'B')).results[0];
    expect(stale.status).toBe('stale');
    if (stale.status === 'stale') expect(stale.current.rev).toBe(2);
    const pull = (await (await call('/api/sync/pull?cursor=0')).json()) as PullResponse;
    expect(pull.records).toHaveLength(1);
    expect(pull.records[0]).toMatchObject({ id: 'p1', rev: 2 });
    const pull2 = (await (await call(`/api/sync/pull?cursor=${pull.cursor}`)).json()) as PullResponse;
    expect(pull2.records).toHaveLength(0);
    const versions = (await (await call('/api/pages/p1/versions')).json()) as { versions: Array<{ rev: number }> };
    expect(versions.versions.map((v) => v.rev)).toEqual([2, 1]);
  });

  it('validates push bodies', async () => {
    const { call } = setup();
    const bad = await call('/api/sync/push', { method: 'POST', body: JSON.stringify({ deviceId: 'A', changes: [{ kind: 'nope', id: 'x', baseRev: 0, data: {} }] }) });
    expect(bad.status).toBe(400);
  });

  it('stores files and serves them back', async () => {
    const { call } = setup();
    const res = await call('/api/files?id=abcdefgh12', { method: 'POST', body: 'PNGDATA', headers: { 'Content-Type': 'image/png', 'X-File-Name': 'a.png' } });
    expect(await res.json()).toMatchObject({ id: 'abcdefgh12', size: 7 });
    const got = await call('/api/files/abcdefgh12');
    expect(got.headers.get('Content-Type')).toBe('image/png');
    expect(await got.text()).toBe('PNGDATA');
  });

  it('shares a page publicly, escapes raw HTML and unshares it', async () => {
    const { call } = setup();
    const data = newPage(1, { body: '# Shared\n<script>alert(1)</script>\n\n[bad](javascript:alert(1)) ![img](file:abcdefgh12)' });
    await call('/api/sync/push', { method: 'POST', body: JSON.stringify({ deviceId: 'A', changes: [{ kind: 'page', id: 'p1', baseRev: 0, data }] }) });
    await call('/api/profile', { method: 'PUT', body: JSON.stringify({ name: 'Red', handle: 'Red!' }) });
    const { slug } = (await (await call('/api/shares', { method: 'POST', body: JSON.stringify({ pageId: 'p1' }) })).json()) as { slug: string };
    const html = await (await call(`/s/${slug}`, {}, false)).text();
    expect(html).toContain('<h1>Shared</h1>');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(1)');
    expect(html).not.toMatch(/href="javascript:/i);
    expect(html).toContain(`/s/${slug}/files/abcdefgh12`);
    expect(html).toContain('Red');
    expect((await call(`/@red/${slug}`, {}, false)).status).toBe(200);
    const md = await call(`/s/${slug}.md`, {}, false);
    expect(await md.text()).toContain('# Shared');
    await call(`/s/${slug}`, {}, false);
    await call(`/api/shares/${slug}`, { method: 'DELETE' });
    expect((await call(`/s/${slug}`, {}, false)).status).toBe(404);
  });

  it('refuses to share a locked page', async () => {
    const { call } = setup();
    const data = newPage(1, { body: 'T\nCIPHER', locked: true });
    await call('/api/sync/push', { method: 'POST', body: JSON.stringify({ deviceId: 'A', changes: [{ kind: 'page', id: 'p1', baseRev: 0, data }] }) });
    expect((await call('/api/shares', { method: 'POST', body: JSON.stringify({ pageId: 'p1' }) })).status).toBe(400);
  });

  it('writes a nightly backup to the bucket', async () => {
    const { env, call } = setup();
    await call('/api/sync/push', { method: 'POST', body: JSON.stringify({ deviceId: 'A', changes: [{ kind: 'page', id: 'p1', baseRev: 0, data: newPage(1, { body: 'x' }) }] }) });
    await backup(env, new Date('2026-12-20T03:17:00Z'));
    const obj = await env.FILES.get('backups/2026-12-20.json');
    const json = JSON.parse(await new Response(obj!.body).text());
    expect(json.records).toHaveLength(1);
  });

  it('answers CORS preflight only for allowed origins', async () => {
    const { call } = setup();
    const ok = await call('/api/sync/pull', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET' } }, false);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    const bad = await call('/api/sync/pull', { method: 'OPTIONS', headers: { Origin: 'http://evil.test', 'Access-Control-Request-Method': 'GET' } }, false);
    expect(bad.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
