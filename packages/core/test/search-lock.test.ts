import { describe, expect, it } from 'vitest';
import { lockBody, unlockBody, newPage, searchPages, markdownToPlainText, fileNameFor, pageLinks } from '../src';

describe('search', () => {
  const pages = [
    { id: '1', data: newPage(1, { body: '# Groceries\nmilk and eggs #home' }) },
    { id: '2', data: newPage(2, { body: '# Work plan\nShip the milkshake feature', folderId: 'f' }) },
    { id: '3', data: newPage(3, { body: '# Old\nmilk', deletedAt: 5 }) },
  ];
  it('matches titles and text, title first', () => {
    const hits = searchPages(pages, 'milk');
    expect(hits.map((h) => h.id)).toEqual(['2', '1']);
    expect(searchPages(pages, 'groceries')[0].id).toBe('1');
  });
  it('requires every word and gives highlighted snippets', () => {
    const [hit] = searchPages(pages, 'ship milkshake');
    expect(hit.id).toBe('2');
    expect(hit.ranges.length).toBeGreaterThan(0);
    expect(searchPages(pages, 'ship eggs')).toEqual([]);
  });
  it('filters by folder and tag', () => {
    expect(searchPages(pages, 'milk', { folderIds: new Set(['f']) }).map((h) => h.id)).toEqual(['2']);
    expect(searchPages(pages, '', { tag: 'home' }).map((h) => h.id)).toEqual(['1']);
  });
  it('ignores accents and case', () => {
    const p = [{ id: 'x', data: newPage(1, { body: 'Café crème' }) }];
    expect(searchPages(p, 'CAFE creme')).toHaveLength(1);
  });
});

describe('locked pages', () => {
  it('round-trips with the right password and fails with a wrong one', async () => {
    const locked = await lockBody('# Secret\nmy text', 'Secret', 'pw');
    expect(locked.startsWith('Secret\n')).toBe(true);
    expect(locked).not.toContain('my text');
    expect(await unlockBody(locked, 'pw')).toBe('# Secret\nmy text');
    await expect(unlockBody(locked, 'nope')).rejects.toBeTruthy();
  });
});

describe('markdown helpers', () => {
  it('converts to plain text', () => {
    expect(markdownToPlainText('# Hi\n- [x] done\n- item\n**b** _i_ [l](http://x)')).toBe('Hi\n☑ done\n• item\nb i l (http://x)');
  });
  it('makes safe file names and finds page links', () => {
    expect(fileNameFor('a/b: c?', 'md')).toBe('a b c.md');
    expect(pageLinks('see [x](page:abc-1) and [y](https://x)')).toEqual(['abc-1']);
  });
});
