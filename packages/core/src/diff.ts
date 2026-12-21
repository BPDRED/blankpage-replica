/**
 * Line diff (Myers O(ND)) and a diff3-style three-way merge.
 *
 * Markdown pages are merged line by line: one line is one paragraph, list
 * item or heading, so two devices editing different paragraphs merge cleanly
 * and only real overlaps become conflicts.
 */

export type DiffOp = { type: 'equal' | 'add' | 'del'; lines: string[] };

export function splitLines(text: string): string[] {
  if (text === '') return [];
  return text.split('\n');
}

export function joinLines(lines: string[]): string {
  return lines.join('\n');
}

/** Myers diff on two arrays of lines. Returns grouped operations. */
export function diffArrays(a: string[], b: string[]): DiffOp[] {
  // Trim common prefix and suffix to keep the search small.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const ops: DiffOp[] = [];
  const push = (type: DiffOp['type'], line: string) => {
    const last = ops[ops.length - 1];
    if (last && last.type === type) last.lines.push(line);
    else ops.push({ type, lines: [line] });
  };
  for (let i = 0; i < start; i++) push('equal', a[i]);
  for (const [type, line] of myers(midA, midB)) push(type, line);
  for (let i = endA; i < a.length; i++) push('equal', a[i]);
  return ops;
}

function myers(a: string[], b: string[]): Array<['equal' | 'add' | 'del', string]> {
  const n = a.length;
  const m = b.length;
  if (n === 0) return b.map((l) => ['add', l]);
  if (m === 0) return a.map((l) => ['del', l]);
  const max = n + m;
  const offset = max;
  let v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) x = v[offset + k + 1];
      else x = v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
  }
  // Backtrack.
  const out: Array<['equal' | 'add' | 'del', string]> = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const vd = trace[d];
    const k = x - y;
    let prevK: number;
    if (k === -d || (k !== d && vd[offset + k - 1] < vd[offset + k + 1])) prevK = k + 1;
    else prevK = k - 1;
    const prevX = vd[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      out.push(['equal', a[x - 1]]);
      x--;
      y--;
    }
    if (d > 0) {
      if (x === prevX) out.push(['add', b[y - 1]]);
      else out.push(['del', a[x - 1]]);
    }
    x = prevX;
    y = prevY;
  }
  return out.reverse();
}

export function diffLines(a: string, b: string): DiffOp[] {
  return diffArrays(splitLines(a), splitLines(b));
}

/** Count words in a Markdown string (used by history "+N words"). */
export function countWords(text: string): number {
  const m = text.replace(/&nbsp;/g, ' ').replace(/[#>*_`~\-[\]()|]/g, ' ').match(/[\p{L}\p{N}']+/gu);
  return m ? m.length : 0;
}

interface Hunk {
  side: 'mine' | 'theirs';
  oStart: number;
  oEnd: number;
  sStart: number;
  sEnd: number;
}

function hunks(o: string[], s: string[], side: Hunk['side']): Hunk[] {
  const out: Hunk[] = [];
  let oi = 0;
  let si = 0;
  let cur: Hunk | null = null;
  for (const op of diffArrays(o, s)) {
    if (op.type === 'equal') {
      if (cur) {
        out.push(cur);
        cur = null;
      }
      oi += op.lines.length;
      si += op.lines.length;
      continue;
    }
    if (!cur) cur = { side, oStart: oi, oEnd: oi, sStart: si, sEnd: si };
    if (op.type === 'del') {
      oi += op.lines.length;
      cur.oEnd = oi;
    } else {
      si += op.lines.length;
      cur.sEnd = si;
    }
  }
  if (cur) out.push(cur);
  return out;
}

export interface MergeConflictBlock {
  base: string[];
  mine: string[];
  theirs: string[];
}

export type MergeChunk = { type: 'ok'; lines: string[] } | ({ type: 'conflict' } & MergeConflictBlock);

export interface MergeResult {
  clean: boolean;
  chunks: MergeChunk[];
  /** Merged text. When not clean, conflicting regions keep "mine". */
  text: string;
}

/**
 * Three-way merge of Markdown text. Changes from both sides are kept when
 * they touch different lines; lines changed differently on both sides become
 * a conflict block.
 */
export function merge3(base: string, mine: string, theirs: string): MergeResult {
  if (mine === theirs) return { clean: true, chunks: [{ type: 'ok', lines: splitLines(mine) }], text: mine };
  if (base === mine) return { clean: true, chunks: [{ type: 'ok', lines: splitLines(theirs) }], text: theirs };
  if (base === theirs) return { clean: true, chunks: [{ type: 'ok', lines: splitLines(mine) }], text: mine };

  const o = splitLines(base);
  const a = splitLines(mine);
  const b = splitLines(theirs);
  const all = [...hunks(o, a, 'mine'), ...hunks(o, b, 'theirs')].sort(
    (x, y) => x.oStart - y.oStart || x.oEnd - y.oEnd,
  );

  const chunks: MergeChunk[] = [];
  const pushOk = (lines: string[]) => {
    if (!lines.length) return;
    const last = chunks[chunks.length - 1];
    if (last && last.type === 'ok') last.lines.push(...lines);
    else chunks.push({ type: 'ok', lines: [...lines] });
  };

  let oPos = 0;
  let i = 0;
  while (i < all.length) {
    const first = all[i];
    let rStart = first.oStart;
    let rEnd = first.oEnd;
    const group: Hunk[] = [first];
    let j = i + 1;
    // Hunks that overlap or touch the region are merged into it.
    while (j < all.length && all[j].oStart <= rEnd) {
      group.push(all[j]);
      rEnd = Math.max(rEnd, all[j].oEnd);
      j++;
    }
    rStart = Math.min(...group.map((h) => h.oStart));
    pushOk(o.slice(oPos, rStart));

    const sideText = (side: Hunk['side'], src: string[]) => {
      const hs = group.filter((h) => h.side === side);
      if (!hs.length) return o.slice(rStart, rEnd);
      const f = hs[0];
      const l = hs[hs.length - 1];
      const s = f.sStart - (f.oStart - rStart);
      const e = l.sEnd + (rEnd - l.oEnd);
      return src.slice(s, e);
    };
    const hasMine = group.some((h) => h.side === 'mine');
    const hasTheirs = group.some((h) => h.side === 'theirs');
    const mineText = sideText('mine', a);
    const theirsText = sideText('theirs', b);
    if (hasMine && !hasTheirs) pushOk(mineText);
    else if (!hasMine && hasTheirs) pushOk(theirsText);
    else if (mineText.join('\n') === theirsText.join('\n')) pushOk(mineText);
    else chunks.push({ type: 'conflict', base: o.slice(rStart, rEnd), mine: mineText, theirs: theirsText });

    oPos = rEnd;
    i = j;
  }
  pushOk(o.slice(oPos));

  const clean = !chunks.some((c) => c.type === 'conflict');
  const text = joinLines(chunks.flatMap((c) => (c.type === 'ok' ? c.lines : c.mine)));
  return { clean, chunks, text };
}

/** Text with git-style markers, used as the starting point for "merge by hand". */
export function conflictMarkers(result: MergeResult): string {
  return joinLines(
    result.chunks.flatMap((c) =>
      c.type === 'ok' ? c.lines : ['<<<<<<< this device', ...c.mine, '=======', ...c.theirs, '>>>>>>> other device'],
    ),
  );
}
