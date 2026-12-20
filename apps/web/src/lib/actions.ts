import {
  countWords,
  localWrite,
  lockBody,
  newFolder,
  newPage,
  newSmartFolder,
  RECENTLY_DELETED_DAYS,
  resolveConflict,
  titleOf,
  unlockBody,
  type ConflictChoice,
  type FolderData,
  type LocalRecord,
  type PageData,
  type SmartFolderData,
} from '@bp/core';
import { db, dexieStore, newId, asRecord } from './db';
import { scheduleSync, setConflictCount } from './sync';

export type PageRec = LocalRecord<PageData>;
export type FolderRec = LocalRecord<FolderData>;
export type SmartRec = LocalRecord<SmartFolderData>;

const now = () => Date.now();

async function write<D extends PageData | FolderData | SmartFolderData>(
  kind: 'page' | 'folder' | 'smartFolder',
  id: string,
  fn: (d: D | undefined) => D,
) {
  const r = await localWrite<D>(dexieStore, kind, id, fn);
  scheduleSync();
  return r;
}

// ---------- pages ----------

export async function createPage(opts: Partial<PageData> = {}): Promise<string> {
  const id = newId();
  await write<PageData>('page', id, () => newPage(now(), opts));
  return id;
}

export async function getPage(id: string): Promise<PageRec | undefined> {
  return (await dexieStore.get('page', id)) as PageRec | undefined;
}

/** Save the body of a page (called on every debounced keystroke). Also records local history. */
export async function savePageBody(id: string, body: string) {
  const cur = await getPage(id);
  if (!cur || cur.data.body === body) return;
  await write<PageData>('page', id, (p) => ({ ...p!, body, updatedAt: now() }));
  if (!cur.data.locked) await maybeSnapshot(id, cur.data.body, body);
}

export async function updatePage(id: string, patch: Partial<PageData>) {
  await write<PageData>('page', id, (p) => ({ ...p!, ...patch, updatedAt: patch.updatedAt ?? now() }));
}

/** Rename = change the first line, keeping its Markdown prefix (e.g. "# "). */
export async function renamePage(id: string, title: string) {
  const p = await getPage(id);
  if (!p || p.data.locked) return;
  const lines = p.data.body.split('\n');
  const idx = lines.findIndex((l) => l.trim() !== '');
  if (idx < 0) lines.splice(0, lines.length, `# ${title}`);
  else {
    const prefix = lines[idx].match(/^\s{0,3}(#{1,6}\s+)?/)?.[0] ?? '';
    lines[idx] = prefix + title;
  }
  await savePageBody(id, lines.join('\n'));
}

export async function duplicatePage(id: string): Promise<string | null> {
  const p = await getPage(id);
  if (!p) return null;
  const lines = p.data.body.split('\n');
  if (!p.data.locked && lines.length) lines[0] = lines[0] + ' (copy)';
  return createPage({ ...p.data, body: p.data.locked ? p.data.body : lines.join('\n'), pinned: false, shareSlug: null, createdAt: now() });
}

export const trashPage = (id: string) => updatePage(id, { deletedAt: now(), pinned: false });
export const restorePage = (id: string) => updatePage(id, { deletedAt: null });
/** Delete forever: keep a tombstone so other devices delete it too. */
export const purgePage = (id: string) => updatePage(id, { purgedAt: now(), body: '', deletedAt: now(), shareSlug: null });

export async function setPinned(id: string, pinned: boolean) {
  const pins = (await allPages()).filter((p) => p.data.pinned);
  await updatePage(id, { pinned, pinOrder: pinned ? Math.max(0, ...pins.map((p) => p.data.pinOrder)) + 1 : 0, updatedAt: (await getPage(id))!.data.updatedAt });
}

export async function reorderPins(orderedIds: string[]) {
  for (let i = 0; i < orderedIds.length; i++) {
    const p = await getPage(orderedIds[i]);
    if (p && p.data.pinOrder !== i + 1) await updatePage(orderedIds[i], { pinOrder: i + 1, updatedAt: p.data.updatedAt });
  }
}

export async function movePages(ids: string[], folderId: string | null) {
  for (const id of ids) {
    const p = await getPage(id);
    if (p && p.data.folderId !== folderId) await updatePage(id, { folderId, updatedAt: p.data.updatedAt });
  }
}

export async function allPages(): Promise<PageRec[]> {
  return (await db.records.where('kind').equals('page').toArray()).map(asRecord) as PageRec[];
}

/** Move pages deleted more than 30 days ago out of Recently Deleted for good; drop empty pages. */
export async function housekeeping(currentId: string | null) {
  const cutoff = now() - RECENTLY_DELETED_DAYS * 86_400_000;
  for (const p of await allPages()) {
    if (p.data.purgedAt) continue;
    if (p.data.deletedAt && p.data.deletedAt < cutoff) await purgePage(p.id);
    // Empty pages are cleaned up automatically (like blank.page), except the one open now.
    else if (!p.data.deletedAt && p.id !== currentId && p.data.body.trim() === '' && !p.data.pinned && p.rev === 0 && now() - p.data.createdAt > 60_000)
      await db.records.delete(`page:${p.id}`);
  }
}

// ---------- local version history ----------

async function maybeSnapshot(pageId: string, before: string, after: string) {
  const last = await db.versions.where('[pageId+at]').between([pageId, 0], [pageId, Infinity]).last();
  const t = now();
  const big = Math.abs(countWords(after) - countWords(last?.body ?? before)) >= 40;
  if (!last) {
    if (before.trim()) await db.versions.add({ pageId, at: t - 1, body: before, words: countWords(before) });
    await db.versions.add({ pageId, at: t, body: after, words: countWords(after) });
  } else if (t - last.at > 5 * 60_000 || big) {
    await db.versions.add({ pageId, at: t, body: after, words: countWords(after) });
  } else {
    // Keep updating the newest snapshot inside the 5-minute window.
    await db.versions.update(last.vid!, { body: after, words: countWords(after), at: t });
  }
}

export async function snapshotNow(pageId: string) {
  const p = await getPage(pageId);
  if (!p || p.data.locked) return;
  const last = await db.versions.where('[pageId+at]').between([pageId, 0], [pageId, Infinity]).last();
  if (last?.body !== p.data.body) await db.versions.add({ pageId, at: now(), body: p.data.body, words: countWords(p.data.body) });
}

export async function localVersions(pageId: string) {
  return (await db.versions.where('[pageId+at]').between([pageId, 0], [pageId, Infinity]).toArray()).reverse();
}

// ---------- folders ----------

export async function createFolder(name: string, parentId: string | null = null): Promise<string> {
  const id = newId();
  await write<FolderData>('folder', id, () => newFolder(now(), name.trim() || 'New folder', parentId));
  return id;
}

export async function updateFolder(id: string, patch: Partial<FolderData>) {
  await write<FolderData>('folder', id, (f) => ({ ...f!, ...patch, updatedAt: now() }));
}

export async function allFolders(): Promise<FolderRec[]> {
  return (await db.records.where('kind').equals('folder').toArray()).map(asRecord) as FolderRec[];
}

/** True if `id` is `ancestorId` or inside it. */
export function isInside(folders: FolderRec[], id: string | null, ancestorId: string): boolean {
  const byId = new Map(folders.map((f) => [f.id, f]));
  let cur = id;
  for (let i = 0; cur && i < 100; i++) {
    if (cur === ancestorId) return true;
    cur = byId.get(cur)?.data.parentId ?? null;
  }
  return false;
}

export async function moveFolder(id: string, parentId: string | null) {
  const folders = await allFolders();
  if (parentId && isInside(folders, parentId, id)) return; // no cycles
  await updateFolder(id, { parentId });
}

/** Delete a folder and its subfolders; their pages go to Recently Deleted (like Apple Notes). */
export async function deleteFolder(id: string) {
  const folders = (await allFolders()).filter((f) => !f.data.deletedAt);
  const doomed = folders.filter((f) => isInside(folders, f.id, id)).map((f) => f.id);
  for (const p of await allPages()) if (p.data.folderId && doomed.includes(p.data.folderId) && !p.data.deletedAt) await trashPage(p.id);
  for (const fid of doomed) await updateFolder(fid, { deletedAt: now() });
}

// ---------- smart folders ----------

export async function saveSmartFolder(id: string | null, data: Partial<SmartFolderData>): Promise<string> {
  const sid = id ?? newId();
  await write<SmartFolderData>('smartFolder', sid, (s) => ({ ...(s ?? newSmartFolder(now())), ...data, updatedAt: now() }));
  return sid;
}
export const deleteSmartFolder = (id: string) => saveSmartFolder(id, { deletedAt: now() });

export function matchesSmart(s: SmartFolderData, p: PageData, tags: string[], folders: FolderRec[]): boolean {
  if (p.deletedAt || p.purgedAt) return false;
  if (s.tags.length && !s.tags.every((t) => tags.includes(t.replace(/^#/, '').toLowerCase()))) return false;
  if (s.folderId && !isInside(folders, p.folderId, s.folderId)) return false;
  if (s.editedWithinDays > 0 && p.updatedAt < now() - s.editedWithinDays * 86_400_000) return false;
  if (s.text && !(p.locked ? '' : p.body).toLowerCase().includes(s.text.toLowerCase())) return false;
  return true;
}

// ---------- locked pages ----------

/** Passwords of pages unlocked in this session (memory only). */
const unlocked = new Map<string, string>();

export function sessionPassword(id: string) {
  return unlocked.get(id);
}

export async function lockPage(id: string, password: string) {
  const p = await getPage(id);
  if (!p || p.data.locked) return;
  const body = await lockBody(p.data.body, titleOf(p.data.body) || 'Locked page', password);
  await db.versions.where('pageId').equals(id).delete(); // history would leak the text
  await updatePage(id, { body, locked: true, shareSlug: null });
  unlocked.set(id, password);
}

export async function unlockForSession(id: string, password: string): Promise<string> {
  const p = await getPage(id);
  if (!p) throw new Error('missing');
  const text = await unlockBody(p.data.body, password);
  unlocked.set(id, password);
  return text;
}

export async function saveLockedBody(id: string, plain: string) {
  const pw = unlocked.get(id);
  if (!pw) return;
  await savePageBody(id, await lockBody(plain, titleOf(plain) || 'Locked page', pw));
}

export async function removeLock(id: string, password: string) {
  const text = await unlockForSession(id, password);
  await updatePage(id, { body: text, locked: false });
  unlocked.delete(id);
}

export function forgetUnlocked() {
  unlocked.clear();
}

// ---------- conflicts ----------

export async function resolve(id: string, choice: ConflictChoice | { keep: 'both' }) {
  const c = choice.keep === 'both' && !('newId' in choice) ? { keep: 'both' as const, newId: newId() } : (choice as ConflictChoice);
  await resolveConflict(dexieStore, 'page', id, c);
  scheduleSync(200);
  return c.keep === 'both' ? c.newId : null;
}

export function countConflicts(recs: LocalRecord[]) {
  const n = recs.filter((r) => r.conflict).length;
  setConflictCount(n);
  return n;
}

// ---------- import ----------

export async function importFiles(files: File[], folderId: string | null): Promise<string[]> {
  const ids: string[] = [];
  for (const f of files) {
    if (!/\.(md|markdown|txt)$/i.test(f.name) && !f.type.startsWith('text/')) continue;
    let body = await f.text();
    if (!titleOf(body)) body = `# ${f.name.replace(/\.[^.]+$/, '')}\n\n${body}`;
    ids.push(await createPage({ body, folderId, createdAt: f.lastModified || now(), updatedAt: f.lastModified || now() }));
  }
  return ids;
}
