import { useSyncExternalStore } from 'react';
import { SyncEngine, type PullResponse, type PushRequest, type PushResponse, type Transport } from '@bp/core';
import { db, deviceId, dexieStore } from './db';
import { getSettings } from './settings';

export type SyncState =
  | { kind: 'local' } // no server set: this device only
  | { kind: 'idle'; at: number | null }
  | { kind: 'syncing' }
  | { kind: 'offline' }
  | { kind: 'error'; message: string };

let state: SyncState = { kind: getSettings().syncUrl ? 'idle' : 'local', at: null } as SyncState;
let conflicts = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function useSyncState() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}

export function apiBase(): string {
  return getSettings().syncUrl.replace(/\/+$/, '');
}

export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const { syncToken } = getSettings();
  const headers = new Headers(init.headers);
  if (syncToken) headers.set('Authorization', `Bearer ${syncToken}`);
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await fetch(apiBase() + path, { ...init, headers, credentials: syncToken ? 'omit' : 'include' });
  if (res.status === 401) throw new Error('The sync server refused the token. Check Sync settings.');
  return res;
}

const httpTransport: Transport = {
  async push(req: PushRequest) {
    const res = await api('/api/sync/push', { method: 'POST', body: JSON.stringify(req) });
    if (!res.ok) throw new Error(`Push failed (${res.status})`);
    return (await res.json()) as PushResponse;
  },
  async pull(cursor: number, limit = 500) {
    const res = await api(`/api/sync/pull?cursor=${cursor}&limit=${limit}`);
    if (!res.ok) throw new Error(`Pull failed (${res.status})`);
    return (await res.json()) as PullResponse;
  },
};

async function uploadFiles() {
  const pending = await db.files.where('uploaded').equals(0).toArray();
  for (const f of pending) {
    const res = await api(`/api/files?id=${encodeURIComponent(f.id)}`, {
      method: 'POST',
      body: f.blob,
      headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(f.name) },
    });
    if (res.ok) await db.files.update(f.id, { uploaded: 1 });
  }
}

let running: Promise<void> | null = null;
let again = false;

/** Run a sync now (coalesces overlapping calls). */
export function syncNow(): Promise<void> {
  if (!getSettings().syncUrl) {
    state = { kind: 'local' };
    emit();
    return Promise.resolve();
  }
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      if (!navigator.onLine) {
        state = { kind: 'offline' };
        emit();
        break;
      }
      state = { kind: 'syncing' };
      emit();
      try {
        await uploadFiles();
        const engine = new SyncEngine(dexieStore, httpTransport, await deviceId());
        await engine.sync();
        state = { kind: 'idle', at: Date.now() };
      } catch (e) {
        state = navigator.onLine ? { kind: 'error', message: (e as Error).message } : { kind: 'offline' };
      }
      emit();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

let debounce: ReturnType<typeof setTimeout> | undefined;
/** Called after every local write: sync a little later. */
export function scheduleSync(delay = 2000) {
  clearTimeout(debounce);
  debounce = setTimeout(() => void syncNow(), delay);
}

let timer: ReturnType<typeof setInterval> | undefined;
/** Background sync: on reconnect, on focus, and every few minutes. */
export function startSyncLoop() {
  window.addEventListener('online', () => void syncNow());
  window.addEventListener('offline', () => {
    if (getSettings().syncUrl) {
      state = { kind: 'offline' };
      emit();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
  });
  window.addEventListener('focus', () => void syncNow());
  const restart = () => {
    clearInterval(timer);
    timer = setInterval(() => void syncNow(), Math.max(1, getSettings().syncEvery) * 60_000);
  };
  restart();
  void syncNow();
  return restart;
}

export function conflictCount() {
  return conflicts;
}
export function setConflictCount(n: number) {
  if (n !== conflicts) {
    conflicts = n;
    emit();
  }
}
