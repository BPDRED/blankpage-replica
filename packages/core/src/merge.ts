import { merge3 } from './diff';
import type { AnyData, ConflictReason, Kind, PageData } from './model';

export interface RecordMergeResult<D> {
  merged: D;
  conflict: ConflictReason | null;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Field-by-field three-way merge. When both sides changed a field differently, theirs wins. */
function mergeFields<D extends object>(base: D | null, mine: D, theirs: D, skip: string[] = []): D {
  const out: Record<string, unknown> = { ...(theirs as Record<string, unknown>) };
  const b = (base ?? {}) as Record<string, unknown>;
  const m = mine as Record<string, unknown>;
  const t = theirs as Record<string, unknown>;
  for (const key of new Set([...Object.keys(m), ...Object.keys(t)])) {
    if (skip.includes(key)) continue;
    const mineChanged = !same(m[key], b[key]);
    const theirsChanged = !same(t[key], b[key]);
    if (mineChanged && !theirsChanged) out[key] = m[key];
  }
  return out as D;
}

function isGone(d: { deletedAt: number | null; purgedAt: number | null }): boolean {
  return d.deletedAt != null || d.purgedAt != null;
}

/**
 * Merge our local copy with a newer server copy.
 * - Page bodies: line-based 3-way merge; overlapping edits are a conflict.
 * - Other fields: 3-way per field; a clash keeps the server value.
 * - Delete vs edit: a conflict, never a silent loss.
 */
export function mergeRecord(kind: Kind, base: AnyData | null, mine: AnyData, theirs: AnyData): RecordMergeResult<AnyData> {
  if (same(mine, theirs)) return { merged: theirs, conflict: null };
  if (base && same(base, mine)) return { merged: theirs, conflict: null };
  if (base && same(base, theirs)) return { merged: mine, conflict: null };

  if (kind !== 'page') {
    const merged = mergeFields(base, mine, theirs, ['updatedAt']);
    (merged as { updatedAt: number }).updatedAt = Math.max(
      (mine as { updatedAt: number }).updatedAt,
      (theirs as { updatedAt: number }).updatedAt,
    );
    return { merged, conflict: null };
  }

  const b = base as PageData | null;
  const m = mine as PageData;
  const t = theirs as PageData;
  const baseBody = b ? b.body : '';
  const mineEditedBody = m.body !== baseBody;
  const theirsEditedBody = t.body !== baseBody;

  // Deleted forever on one side wins unless the other side edited the text.
  if (t.purgedAt != null && !m.purgedAt) {
    if (mineEditedBody) return { merged: m, conflict: 'deleted-remotely' };
    return { merged: t, conflict: null };
  }
  if (m.purgedAt != null && !t.purgedAt) {
    if (theirsEditedBody) return { merged: m, conflict: 'deleted-locally' };
    return { merged: m, conflict: null };
  }
  // Moved to Recently Deleted on one side while the text was edited on the other.
  const baseGone = b ? isGone(b) : false;
  if (!baseGone && isGone(t) && !isGone(m) && mineEditedBody) return { merged: m, conflict: 'deleted-remotely' };
  if (!baseGone && isGone(m) && !isGone(t) && theirsEditedBody) return { merged: m, conflict: 'deleted-locally' };

  const merged = mergeFields(b, m, t, ['body', 'updatedAt']);
  merged.updatedAt = Math.max(m.updatedAt, t.updatedAt);

  if (m.locked || t.locked) {
    // Encrypted text can't be merged line by line.
    if (mineEditedBody && theirsEditedBody && m.body !== t.body) return { merged: m, conflict: 'edit' };
    merged.body = mineEditedBody ? m.body : t.body;
    merged.locked = mineEditedBody ? m.locked : t.locked;
    return { merged, conflict: null };
  }

  const r = merge3(baseBody, m.body, t.body);
  if (!r.clean) return { merged: m, conflict: 'edit' };
  merged.body = r.text;
  return { merged, conflict: null };
}
