import { Marked, type Tokens } from 'marked';
import { fileUrl } from './files';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const md = new Marked({ gfm: true, breaks: false, async: false });
md.use({
  walkTokens(token) {
    if (token.type === 'link' || token.type === 'image') {
      const t = token as Tokens.Link | Tokens.Image;
      if (!/^(https?:|mailto:|file:|page:|#)/i.test(t.href)) t.href = '#';
    }
  },
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag) {
      // Only <u> is allowed (underline); everything else is shown as text.
      return /^<\/?u>$/.test(token.text.trim()) ? token.text : esc(token.text);
    },
    image(token: Tokens.Image) {
      if (token.href.startsWith('file:')) return `<img data-file="${esc(token.href.slice(5))}" alt="${esc(token.text)}">`;
      return `<img src="${esc(token.href)}" alt="${esc(token.text)}">`;
    },
    link(token: Tokens.Link) {
      const text = this.parser.parseInline(token.tokens);
      if (token.href.startsWith('page:')) return `<a href="#" data-page="${esc(token.href.slice(5))}">${text}</a>`;
      if (token.href.startsWith('file:')) return `<a href="#" data-file-link="${esc(token.href.slice(5))}">${text}</a>`;
      return `<a href="${esc(token.href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    },
    checkbox({ checked }: Tokens.Checkbox) {
      return `<input type="checkbox" disabled${checked ? ' checked' : ''}> `;
    },
  },
});

/** Markdown to safe HTML for preview, print and export. */
export function renderMarkdown(body: string): string {
  return md.parse(body) as string;
}

/** Replace data-file images with local blob URLs (or data URLs when `inline` for exports). */
export async function hydrateFiles(root: ParentNode, inline = false) {
  for (const img of Array.from(root.querySelectorAll<HTMLImageElement>('img[data-file]'))) {
    const url = await fileUrl(img.dataset.file!);
    if (!url) continue;
    img.src = inline ? await toDataUrl(url) : url;
  }
}

async function toDataUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  return new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.readAsDataURL(blob);
  });
}
