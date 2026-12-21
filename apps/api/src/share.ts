import { Marked, type Tokens } from 'marked';
import { titleOf } from '@bp/core';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function safeHref(href: string, fileBase: string): string {
  if (href.startsWith('file:')) return `${fileBase}/${encodeURIComponent(href.slice(5))}`;
  if (href.startsWith('page:')) return '#';
  if (/^(https?:|mailto:|#|\/)/i.test(href)) return href;
  return '#';
}

/** Render a page as a public, read-only HTML document. Raw HTML in the Markdown is escaped. */
export function renderSharePage(opts: { body: string; author: string; slug: string; base: string }): string {
  const fileBase = `${opts.base}/files`;
  const md = new Marked({ gfm: true, breaks: false, async: false });
  md.use({
    walkTokens(token) {
      if (token.type === 'link' || token.type === 'image') {
        const t = token as Tokens.Link | Tokens.Image;
        t.href = safeHref(t.href, fileBase);
      }
    },
    renderer: {
      html(token: Tokens.HTML | Tokens.Tag) {
        return esc(token.text);
      },
    },
  });
  const html = md.parse(opts.body) as string;
  const title = titleOf(opts.body) || 'Untitled';
  const desc = opts.body.split('\n').slice(1).join(' ').replace(/[#>*_`~[\]()!-]/g, '').trim().slice(0, 160);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta name="robots" content="noindex">
<style>
:root{color-scheme:light dark;--bg:#f9f9f9;--fg:#1a1a1a;--muted:#6b6b6b;--card:#fff;--line:#e6e6e6}
@media (prefers-color-scheme:dark){:root{--bg:#161616;--fg:#ececec;--muted:#9a9a9a;--card:#1f1f1f;--line:#2c2c2c}}
body{margin:0;background:var(--bg);color:var(--fg);font:18px/1.7 "IBM Plex Sans",system-ui,sans-serif}
main{max-width:700px;margin:0 auto;padding:64px 24px}
header{display:flex;justify-content:space-between;align-items:center;color:var(--muted);font-size:14px;margin-bottom:32px;gap:12px;flex-wrap:wrap}
header a,header button{color:var(--fg);background:var(--card);border:1px solid var(--line);border-radius:8px;padding:6px 10px;font:inherit;font-size:13px;text-decoration:none;cursor:pointer}
img{max-width:100%;border-radius:8px}blockquote{border-left:3px solid var(--line);margin:0;padding-left:16px;color:var(--muted)}
pre{background:var(--card);padding:12px;border-radius:8px;overflow:auto}code{font-family:"IBM Plex Mono",monospace;font-size:.9em}
table{border-collapse:collapse}td,th{border:1px solid var(--line);padding:6px 10px}hr{border:0;border-top:1px solid var(--line)}
</style></head>
<body><main>
<header><span>${esc(opts.author || 'Shared page')}</span><span>
<a href="${opts.base}.md" download>Download .md</a>
<button onclick="navigator.clipboard.writeText(document.getElementById('md').value)">Copy as Markdown</button>
<button onclick="navigator.clipboard.writeText(document.querySelector('article').innerText)">Copy as text</button>
</span></header>
<article>${html}</article>
<textarea id="md" hidden>${esc(opts.body)}</textarea>
</main></body></html>`;
}
