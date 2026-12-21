/** Data model shared by the web app, the native apps and the API. */

export type Kind = 'page' | 'folder' | 'smartFolder';

export interface PageData {
  folderId: string | null;
  /** Markdown body. The first line is the title. Encrypted (base64) when `locked`. */
  body: string;
  pinned: boolean;
  pinOrder: number;
  locked: boolean;
  /** Word goal for the word counter (0 = none). */
  wordGoal: number;
  createdAt: number;
  updatedAt: number;
  /** Set when moved to Recently Deleted. */
  deletedAt: number | null;
  /** Set when deleted forever (tombstone kept so other devices delete it too). */
  purgedAt: number | null;
  /** Public share slug, when shared. */
  shareSlug: string | null;
}

export interface FolderData {
  parentId: string | null;
  name: string;
  sort: 'edited' | 'created' | 'title';
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  purgedAt: number | null;
}

/** Apple Notes-style smart folder: a saved filter. */
export interface SmartFolderData {
  name: string;
  /** Tags that must all be present (without '#'). */
  tags: string[];
  folderId: string | null;
  /** Only pages edited within this many days (0 = any). */
  editedWithinDays: number;
  text: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  purgedAt: number | null;
}

export type DataOf<K extends Kind> = K extends 'page' ? PageData : K extends 'folder' ? FolderData : SmartFolderData;

export type AnyData = PageData | FolderData | SmartFolderData;

/** Record as stored on the server. `rev` grows by one on every accepted write. */
export interface ServerRecord<D = AnyData> {
  kind: Kind;
  id: string;
  rev: number;
  data: D;
  /** Server-assigned position in the change log. */
  seq?: number;
  deviceId?: string;
}

export type ConflictReason = 'edit' | 'deleted-remotely' | 'deleted-locally';

export interface Conflict<D = AnyData> {
  reason: ConflictReason;
  /** Server copy that clashed with ours. */
  theirs: D;
  theirsRev: number;
  /** Common ancestor (the copy at our last synced rev). */
  base: D | null;
  detectedAt: number;
}

/** Record as stored on a device. */
export interface LocalRecord<D = AnyData> {
  kind: Kind;
  id: string;
  /** Server rev this copy is based on (0 = never synced). */
  rev: number;
  data: D;
  /** Copy of the server data at `rev`, used as the common base for 3-way merge. */
  base: D | null;
  /** True while there are local changes not yet accepted by the server. */
  dirty: boolean;
  conflict: Conflict<D> | null;
}

export function newPage(now: number, partial: Partial<PageData> = {}): PageData {
  return {
    folderId: null,
    body: '',
    pinned: false,
    pinOrder: 0,
    locked: false,
    wordGoal: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    purgedAt: null,
    shareSlug: null,
    ...partial,
  };
}

export function newFolder(now: number, name: string, parentId: string | null = null): FolderData {
  return { parentId, name, sort: 'edited', createdAt: now, updatedAt: now, deletedAt: null, purgedAt: null };
}

export function newSmartFolder(now: number, partial: Partial<SmartFolderData> = {}): SmartFolderData {
  return {
    name: 'Smart folder',
    tags: [],
    folderId: null,
    editedWithinDays: 0,
    text: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    purgedAt: null,
    ...partial,
  };
}

/** Page title: first non-empty line, without Markdown markers. */
export function titleOf(body: string): string {
  for (const raw of body.split('\n')) {
    const line = raw
      .replace(/&nbsp;|\u00a0/g, ' ')
      .replace(/^\s{0,3}(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, '')
      .replace(/[*_~`]/g, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .trim();
    if (line) return line.slice(0, 120);
  }
  return '';
}

/** `#tags` in a Markdown body (not headings, not inside code). */
export function tagsOf(body: string): string[] {
  const out = new Set<string>();
  const noCode = body.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
  for (const m of noCode.matchAll(/(^|[\s(])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu)) out.add(m[2].toLowerCase());
  return [...out].sort();
}

export const RECENTLY_DELETED_DAYS = 30;
