import { fileNameFor, markdownToPlainText, titleOf, type PageData } from '@bp/core';
import { db } from './db';
import { allFolders, allPages, type FolderRec } from './actions';
import { hydrateFiles, renderMarkdown } from './render';
import { saveBlob } from './platform';

export async function downloadMarkdown(body: string) {
  await saveBlob(new Blob([body], { type: 'text/markdown;charset=utf-8' }), fileNameFor(titleOf(body), 'md'));
}

export async function downloadText(body: string) {
  await saveBlob(new Blob([markdownToPlainText(body)], { type: 'text/plain;charset=utf-8' }), fileNameFor(titleOf(body), 'txt'));
}

const printCss = `body{font:12pt/1.6 "IBM Plex Sans",system-ui,sans-serif;color:#111;max-width:680px;margin:0 auto;padding:24px}
img{max-width:100%}blockquote{border-left:3px solid #ccc;margin:0;padding-left:14px;color:#555}
pre{background:#f4f4f4;padding:10px;border-radius:6px;white-space:pre-wrap}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}
ul.contains-task-list{list-style:none;padding-left:0}`;

/** PDF through the system print dialog ("Save as PDF"), which keeps text selectable. */
export async function downloadPdf(body: string) {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${titleOf(body) || 'Untitled'}</title><style>${printCss}</style></head><body>${renderMarkdown(body)}</body></html>`);
  doc.close();
  await hydrateFiles(doc, true);
  await new Promise((r) => setTimeout(r, 300));
  iframe.contentWindow!.focus();
  iframe.contentWindow!.print();
  setTimeout(() => iframe.remove(), 60_000);
}

/** Word document built from the Markdown structure (headings, lists, quotes, code, bold/italic). */
export async function downloadDocx(body: string) {
  const docx = await import('docx');
  const { Document, Packer, Paragraph, TextRun, HeadingLevel } = docx;
  const runs = (text: string) => {
    const out: InstanceType<typeof TextRun>[] = [];
    const re = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|~~[^~]+~~|`[^`]+`|<u>[^<]+<\/u>|\[[^\]]*\]\([^)]*\))/g;
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index! > last) out.push(new TextRun(text.slice(last, m.index)));
      const t = m[0];
      if (t.startsWith('**') || t.startsWith('__')) out.push(new TextRun({ text: t.slice(2, -2), bold: true }));
      else if (t.startsWith('~~')) out.push(new TextRun({ text: t.slice(2, -2), strike: true }));
      else if (t.startsWith('`')) out.push(new TextRun({ text: t.slice(1, -1), font: 'Courier New' }));
      else if (t.startsWith('<u>')) out.push(new TextRun({ text: t.slice(3, -4), underline: {} }));
      else if (t.startsWith('[')) out.push(new TextRun({ text: t.slice(1, t.indexOf(']')) }));
      else out.push(new TextRun({ text: t.slice(1, -1), italics: true }));
      last = m.index! + t.length;
    }
    if (last < text.length) out.push(new TextRun(text.slice(last)));
    return out;
  };
  const paras: InstanceType<typeof Paragraph>[] = [];
  let inCode = false;
  for (const line of body.split('\n')) {
    if (line.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      paras.push(new Paragraph({ children: [new TextRun({ text: line, font: 'Courier New' })] }));
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const level = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][h[1].length - 1];
      paras.push(new Paragraph({ heading: level, children: runs(h[2]) }));
      continue;
    }
    const task = line.match(/^(\s*)[-*+]\s+\[( |x|X)\]\s+(.*)$/);
    if (task) {
      paras.push(new Paragraph({ children: [new TextRun(task[2].trim() ? '☑ ' : '☐ '), ...runs(task[3])], indent: { left: 360 + task[1].length * 180 } }));
      continue;
    }
    const bullet = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (bullet) {
      paras.push(new Paragraph({ bullet: { level: Math.min(Math.floor(bullet[1].length / 2), 8) }, children: runs(bullet[2]) }));
      continue;
    }
    const num = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
    if (num) {
      paras.push(new Paragraph({ children: [new TextRun(`${num[2]}. `), ...runs(num[3])], indent: { left: 360 + num[1].length * 180 } }));
      continue;
    }
    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      paras.push(new Paragraph({ children: runs(quote[1]), indent: { left: 540 }, style: 'Quote' }));
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      paras.push(new Paragraph({ thematicBreak: true, children: [] }));
      continue;
    }
    paras.push(new Paragraph({ children: runs(line.replace(/!\[[^\]]*\]\([^)]*\)/g, '[image]')) }));
  }
  const doc = new Document({ sections: [{ children: paras }] });
  await saveBlob(await Packer.toBlob(doc), fileNameFor(titleOf(body), 'docx'));
}

function folderPath(folders: FolderRec[], id: string | null): string {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  let cur = id;
  for (let i = 0; cur && i < 50; i++) {
    const f = byId.get(cur);
    if (!f) break;
    parts.unshift(fileNameFor(f.data.name, '').slice(0, -1));
    cur = f.data.parentId;
  }
  return parts.join('/');
}

/** Zip of every page as Markdown, folders kept as directories, files in files/. */
export async function exportAll() {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const folders = (await allFolders()).filter((f) => !f.data.deletedAt);
  const used = new Set<string>();
  const fileIds = new Set<string>();
  for (const p of await allPages()) {
    const d: PageData = p.data;
    if (d.deletedAt || d.purgedAt) continue;
    const dir = folderPath(folders, d.folderId);
    let name = fileNameFor(d.locked ? `${titleOf(d.body)} (locked)` : titleOf(d.body), 'md');
    let path = dir ? `${dir}/${name}` : name;
    for (let i = 2; used.has(path); i++) {
      name = fileNameFor(`${titleOf(d.body)} ${i}`, 'md');
      path = dir ? `${dir}/${name}` : name;
    }
    used.add(path);
    zip.file(path, d.body, { date: new Date(d.updatedAt) });
    for (const m of d.body.matchAll(/\(file:([A-Za-z0-9_-]+)\)/g)) fileIds.add(m[1]);
  }
  for (const id of fileIds) {
    const f = await db.files.get(id);
    if (f) zip.file(`files/${id}-${f.name}`, f.blob);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  await saveBlob(blob, `pages-${new Date().toISOString().slice(0, 10)}.zip`);
}

/** Raw dump of this device's database, for the recovery tool. */
export async function exportLocalBackup() {
  const dump = {
    at: new Date().toISOString(),
    records: await db.records.toArray(),
    versions: await db.versions.toArray(),
    meta: await db.meta.toArray(),
  };
  await saveBlob(new Blob([JSON.stringify(dump)], { type: 'application/json' }), `page-local-backup-${Date.now()}.json`);
}
