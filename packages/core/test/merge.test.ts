import { describe, expect, it } from 'vitest';
import { conflictMarkers, diffLines, merge3, countWords, titleOf, tagsOf } from '../src';

describe('diffLines', () => {
  it('finds added and removed lines', () => {
    const ops = diffLines('a\nb\nc', 'a\nx\nc\nd');
    expect(ops).toEqual([
      { type: 'equal', lines: ['a'] },
      { type: 'del', lines: ['b'] },
      { type: 'add', lines: ['x'] },
      { type: 'equal', lines: ['c'] },
      { type: 'add', lines: ['d'] },
    ]);
  });
  it('handles empty sides', () => {
    expect(diffLines('', 'a')).toEqual([{ type: 'add', lines: ['a'] }]);
    expect(diffLines('a', '')).toEqual([{ type: 'del', lines: ['a'] }]);
    expect(diffLines('', '')).toEqual([]);
  });
  it('diffs a long document quickly', () => {
    const a = Array.from({ length: 5000 }, (_, i) => `line ${i}`);
    const b = [...a];
    b[100] = 'changed';
    b.splice(4000, 1);
    const t = Date.now();
    const ops = diffLines(a.join('\n'), b.join('\n'));
    expect(Date.now() - t).toBeLessThan(500);
    expect(ops.filter((o) => o.type !== 'equal').length).toBe(3);
  });
});

describe('merge3', () => {
  const base = 'Title\n\nPara one\n\nPara two\n\nPara three';
  it('merges edits to different paragraphs', () => {
    const mine = base.replace('Para one', 'Para one (mine)');
    const theirs = base.replace('Para three', 'Para three (theirs)');
    const r = merge3(base, mine, theirs);
    expect(r.clean).toBe(true);
    expect(r.text).toBe('Title\n\nPara one (mine)\n\nPara two\n\nPara three (theirs)');
  });
  it('flags overlapping edits as a conflict', () => {
    const mine = base.replace('Para two', 'Two by me');
    const theirs = base.replace('Para two', 'Two by them');
    const r = merge3(base, mine, theirs);
    expect(r.clean).toBe(false);
    const c = r.chunks.find((x) => x.type === 'conflict');
    expect(c).toMatchObject({ type: 'conflict', mine: ['Two by me'], theirs: ['Two by them'], base: ['Para two'] });
    expect(conflictMarkers(r)).toContain('<<<<<<< this device\nTwo by me\n=======\nTwo by them\n>>>>>>> other device');
  });
  it('accepts identical edits on both sides', () => {
    const both = base.replace('Para two', 'Same');
    expect(merge3(base, both, both)).toMatchObject({ clean: true, text: both });
  });
  it('merges appends at the end with edits at the start', () => {
    const mine = 'New title' + base.slice(5);
    const theirs = base + '\n\nAppended';
    expect(merge3(base, mine, theirs)).toMatchObject({ clean: true, text: mine + '\n\nAppended' });
  });
  it('treats two different appends at the same spot as a conflict', () => {
    const r = merge3('a', 'a\nmine', 'a\ntheirs');
    expect(r.clean).toBe(false);
  });
  it('handles a deletion on one side and an edit elsewhere', () => {
    const mine = base.replace('\n\nPara one', '');
    const theirs = base.replace('Para three', 'Three!');
    expect(merge3(base, mine, theirs)).toMatchObject({ clean: true, text: 'Title\n\nPara two\n\nThree!' });
  });
  it('flags delete vs edit of the same paragraph', () => {
    const mine = base.replace('\n\nPara two', '');
    const theirs = base.replace('Para two', 'Edited two');
    expect(merge3(base, mine, theirs).clean).toBe(false);
  });
});

describe('page helpers', () => {
  it('takes the title from the first line', () => {
    expect(titleOf('# Hello **world**\nbody')).toBe('Hello world');
    expect(titleOf('\n\n- [ ] buy milk')).toBe('buy milk');
    expect(titleOf('')).toBe('');
  });
  it('finds tags but not headings or code', () => {
    expect(tagsOf('# Heading\nSome #work and #Home/kitchen\n`#notatag`')).toEqual(['home/kitchen', 'work']);
  });
  it('counts words', () => {
    expect(countWords('# Hello world\n- one two')).toBe(4);
    expect(countWords('a\n\n&nbsp;\n\nb')).toBe(2);
  });
  it('skips blank-line markers in titles', () => {
    expect(titleOf('&nbsp;\n\nReal title')).toBe('Real title');
  });
});
