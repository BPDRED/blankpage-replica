/** Small Markdown helpers that need no dependencies (exports, previews, word counts). */

export function markdownToPlainText(md: string): string {
  return md
    .split('\n')
    .map((line) =>
      line
        .replace(/&nbsp;|\u00a0/g, ' ')
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s{0,3}>\s?/, '')
        .replace(/^(\s*)[-*+]\s+\[( |x|X)\]\s+/, (_m, s, c) => `${s}${c.trim() ? '☑' : '☐'} `)
        .replace(/^(\s*)[-*+]\s+/, '$1• ')
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]*)\]\(([^)]*)\)/g, '$1 ($2)')
        .replace(/(\*\*|__)(.*?)\1/g, '$2')
        .replace(/(\*|_)(.*?)\1/g, '$2')
        .replace(/~~(.*?)~~/g, '$1')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/, '')
        .replace(/<\/?u>/g, ''),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+$/gm, '');
}

/** Safe file name from a page title. */
export function fileNameFor(title: string, ext: string): string {
  const base = (title || 'Untitled').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
  return `${base}.${ext}`;
}

/** Links to other pages are written as [Title](page:ID). */
export function pageLinks(md: string): string[] {
  return [...md.matchAll(/\]\(page:([A-Za-z0-9_-]+)\)/g)].map((m) => m[1]);
}
