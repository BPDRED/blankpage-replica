import { tagsOf, titleOf, type PageData } from './model';

export interface SearchHit {
  id: string;
  title: string;
  /** Snippet around the first match, with match offsets for highlighting. */
  snippet: string;
  ranges: Array<[number, number]>;
  score: number;
}

export interface SearchOptions {
  folderIds?: Set<string> | null;
  tag?: string | null;
  limit?: number;
}

function normalize(s: string) {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Instant full-text search across titles and content. All words must match;
 * title matches rank higher, then newer pages. Locked pages only match by title.
 */
export function searchPages(pages: Array<{ id: string; data: PageData }>, query: string, opts: SearchOptions = {}): SearchHit[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const hits: SearchHit[] = [];
  for (const { id, data } of pages) {
    if (data.deletedAt || data.purgedAt) continue;
    if (opts.folderIds && !opts.folderIds.has(data.folderId ?? '')) continue;
    if (opts.tag && (data.locked || !tagsOf(data.body).includes(opts.tag))) continue;
    const title = data.locked ? lockedTitle(data) : titleOf(data.body) || 'Untitled';
    const body = data.locked ? '' : data.body;
    const nTitle = normalize(title);
    const nBody = normalize(body);
    if (!words.length) {
      hits.push({ id, title, snippet: '', ranges: [], score: data.updatedAt });
      continue;
    }
    let score = 0;
    let ok = true;
    for (const w of words) {
      const inTitle = nTitle.includes(w);
      const inBody = nBody.includes(w);
      if (!inTitle && !inBody) {
        ok = false;
        break;
      }
      score += inTitle ? 10 : 1;
    }
    if (!ok) continue;
    const first = words.map((w) => nBody.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
    let snippet = '';
    const ranges: Array<[number, number]> = [];
    if (first !== undefined) {
      const start = Math.max(0, first - 40);
      const end = Math.min(body.length, first + 120);
      snippet = (start > 0 ? '…' : '') + body.slice(start, end).replace(/\n+/g, ' ') + (end < body.length ? '…' : '');
      const nSnip = normalize(snippet);
      for (const w of words) {
        let i = nSnip.indexOf(w);
        while (i >= 0) {
          ranges.push([i, i + w.length]);
          i = nSnip.indexOf(w, i + w.length);
        }
      }
      ranges.sort((a, b) => a[0] - b[0]);
    }
    hits.push({ id, title, snippet, ranges, score: score * 1e13 + data.updatedAt });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 50);
}

/** Locked pages store "title\n<ciphertext>" so the list can show a title without unlocking. */
export function lockedTitle(data: PageData): string {
  const nl = data.body.indexOf('\n');
  return (nl >= 0 ? data.body.slice(0, nl) : 'Locked page') || 'Locked page';
}
