import { db, newId } from './db';
import { api, apiBase } from './sync';
import { scheduleSync } from './sync';

const urlCache = new Map<string, string>();

/** Save a pasted or dropped file on this device and queue it for upload. Returns the file id. */
export async function saveFile(file: Blob, name: string): Promise<string> {
  const id = newId();
  await db.files.put({ id, name, type: file.type || 'application/octet-stream', size: file.size, blob: file, uploaded: 0, createdAt: Date.now() });
  scheduleSync();
  return id;
}

/** Object URL for a stored file; downloads it from the sync server (and caches it) when missing. */
export async function fileUrl(id: string): Promise<string | null> {
  if (urlCache.has(id)) return urlCache.get(id)!;
  let f = await db.files.get(id);
  if (!f && apiBase()) {
    try {
      const res = await api(`/api/files/${encodeURIComponent(id)}`);
      if (res.ok) {
        const blob = await res.blob();
        f = { id, name: id, type: blob.type, size: blob.size, blob, uploaded: 1, createdAt: Date.now() };
        await db.files.put(f);
      }
    } catch {
      /* offline */
    }
  }
  if (!f) return null;
  const url = URL.createObjectURL(f.blob);
  urlCache.set(id, url);
  return url;
}

export async function fileInfo(id: string) {
  return db.files.get(id);
}

export function isImage(type: string) {
  return /^image\//.test(type);
}
