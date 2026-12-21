import { Extension, type Editor, type Range } from '@tiptap/core';
import Suggestion, { type SuggestionProps } from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder, CharacterCount } from '@tiptap/extensions';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { Markdown } from '@tiptap/markdown';
import { fileUrl } from './files';

// ---------- a small popup list used by the slash menu, emoji and page-link pickers ----------

interface MenuItem {
  title: string;
  hint?: string;
  icon?: string;
  run: (editor: Editor, range: Range) => void;
}

function popupRenderer() {
  let el: HTMLDivElement | null = null;
  let props: SuggestionProps<MenuItem, MenuItem> | null = null;
  let index = 0;
  const draw = () => {
    if (!el || !props) return;
    el.innerHTML = '';
    if (!props.items.length) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'block';
    props.items.forEach((item, i) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'menu-item' + (i === index ? ' active' : '');
      row.innerHTML = `<span class="mi-icon"></span><span class="mi-title"></span><span class="mi-hint"></span>`;
      (row.children[0] as HTMLElement).textContent = item.icon ?? '';
      (row.children[1] as HTMLElement).textContent = item.title;
      (row.children[2] as HTMLElement).textContent = item.hint ?? '';
      row.onmousedown = (e) => {
        e.preventDefault();
        props!.command(item);
      };
      el!.appendChild(row);
    });
    const rect = props.clientRect?.();
    if (rect) {
      const below = rect.bottom + 6;
      const h = Math.min(320, el.scrollHeight);
      el.style.left = `${Math.min(rect.left, window.innerWidth - 270)}px`;
      el.style.top = below + h > window.innerHeight ? `${Math.max(8, rect.top - h - 6)}px` : `${below}px`;
    }
    el.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  };
  return {
    onStart(p: SuggestionProps<MenuItem, MenuItem>) {
      props = p;
      index = 0;
      el = document.createElement('div');
      el.className = 'popup-menu';
      document.body.appendChild(el);
      draw();
    },
    onUpdate(p: SuggestionProps<MenuItem, MenuItem>) {
      props = p;
      index = Math.min(index, Math.max(0, p.items.length - 1));
      draw();
    },
    onKeyDown({ event }: { event: KeyboardEvent }) {
      if (!props || !props.items.length) return false;
      if (event.key === 'ArrowDown') index = (index + 1) % props.items.length;
      else if (event.key === 'ArrowUp') index = (index - 1 + props.items.length) % props.items.length;
      else if (event.key === 'Enter' || event.key === 'Tab') {
        props.command(props.items[index]);
        return true;
      } else if (event.key === 'Escape') {
        el?.remove();
        el = null;
        return true;
      } else return false;
      draw();
      return true;
    },
    onExit() {
      el?.remove();
      el = null;
      props = null;
    },
  };
}

function menuExtension(name: string, char: string, items: (query: string, editor: Editor) => MenuItem[] | Promise<MenuItem[]>, startOfLine = false) {
  return Extension.create({
    name,
    addProseMirrorPlugins() {
      return [
        Suggestion<MenuItem, MenuItem>({
          pluginKey: new PluginKey(name),
          editor: this.editor,
          char,
          startOfLine,
          allowSpaces: false,
          items: ({ query, editor }) => items(query, editor),
          command: ({ editor, range, props }) => props.run(editor, range),
          render: popupRenderer,
        }),
      ];
    },
  });
}

// ---------- slash menu ----------

export interface EditorHooks {
  dictate: () => void;
  pickImage: () => void;
  pickFile: () => void;
  pickPageLink: (insert: (id: string, title: string) => void) => void;
  promptLink: () => void;
}

export function slashItems(hooks: EditorHooks): MenuItem[] {
  const del = (e: Editor, r: Range) => e.chain().focus().deleteRange(r);
  return [
    { title: 'Dictate', icon: '🎙', hint: 'Ctrl+D', run: (e, r) => (del(e, r).run(), hooks.dictate()) },
    { title: 'Heading 1', icon: 'H1', hint: '#', run: (e, r) => del(e, r).setNode('heading', { level: 1 }).run() },
    { title: 'Heading 2', icon: 'H2', hint: '##', run: (e, r) => del(e, r).setNode('heading', { level: 2 }).run() },
    { title: 'Heading 3', icon: 'H3', hint: '###', run: (e, r) => del(e, r).setNode('heading', { level: 3 }).run() },
    { title: 'Bulleted list', icon: '•', hint: '-', run: (e, r) => del(e, r).toggleBulletList().run() },
    { title: 'Numbered list', icon: '1.', hint: '1.', run: (e, r) => del(e, r).toggleOrderedList().run() },
    { title: 'Checklist', icon: '☑', hint: '[ ]', run: (e, r) => del(e, r).toggleTaskList().run() },
    { title: 'Quote', icon: '❝', hint: '>', run: (e, r) => del(e, r).toggleBlockquote().run() },
    { title: 'Code block', icon: '{}', hint: '```', run: (e, r) => del(e, r).toggleCodeBlock().run() },
    { title: 'Table', icon: '▦', run: (e, r) => del(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { title: 'Link', icon: '🔗', hint: 'Ctrl+Shift+U', run: (e, r) => (del(e, r).run(), hooks.promptLink()) },
    { title: 'Link to page', icon: '↗', run: (e, r) => (del(e, r).run(), hooks.pickPageLink((id, title) => e.chain().focus().insertContent([{ type: 'text', text: title || 'Untitled', marks: [{ type: 'link', attrs: { href: `page:${id}` } }] }, { type: 'text', text: ' ' }]).run())) },
    { title: 'Image', icon: '🖼', run: (e, r) => (del(e, r).run(), hooks.pickImage()) },
    { title: 'Attachment', icon: '📎', run: (e, r) => (del(e, r).run(), hooks.pickFile()) },
    { title: 'Divider', icon: '—', hint: '---', run: (e, r) => del(e, r).setHorizontalRule().run() },
  ];
}

function filter(items: MenuItem[], q: string) {
  const s = q.toLowerCase();
  return items.filter((i) => i.title.toLowerCase().includes(s)).slice(0, 15);
}

// ---------- emoji on ":" ----------

type EmojiData = Array<{ emoji?: string; shortcodes: string[]; tags?: string[] }>;
let EMOJI: EmojiData | null = null;

/** The emoji list is large, so it loads the first time ":" is typed. */
async function emojiItems(query: string): Promise<MenuItem[]> {
  if (!query) return [];
  if (!EMOJI) EMOJI = (await import('@tiptap/extension-emoji')).gitHubEmojis.filter((e) => e.emoji) as EmojiData;
  const q = query.toLowerCase();
  const starts = EMOJI.filter((e) => e.shortcodes.some((s) => s.startsWith(q)));
  const has = EMOJI.filter((e) => !starts.includes(e) && (e.shortcodes.some((s) => s.includes(q)) || e.tags?.some((t) => t.startsWith(q))));
  return [...starts, ...has].slice(0, 8).map((e) => ({
    title: `:${e.shortcodes[0]}:`,
    icon: e.emoji!,
    run: (ed, r) => ed.chain().focus().deleteRange(r).insertContent(e.emoji! + ' ').run(),
  }));
}

// ---------- images stored as file:<id> ----------

const FileImage = Image.extend({
  addNodeView() {
    return ({ node }) => {
      const img = document.createElement('img');
      img.alt = node.attrs.alt ?? '';
      const set = (src: string) => {
        if (src?.startsWith('file:')) {
          img.dataset.file = src.slice(5);
          void fileUrl(src.slice(5)).then((u) => {
            if (u) img.src = u;
            else img.alt = `${node.attrs.alt || 'Image'} (not downloaded yet)`;
          });
        } else img.src = src;
      };
      set(node.attrs.src);
      return {
        dom: img,
        update(n) {
          if (n.type.name !== 'image') return false;
          if (n.attrs.src !== node.attrs.src) set(n.attrs.src);
          return true;
        },
      };
    };
  },
}).configure({ inline: false, allowBase64: false });

// ---------- everything together ----------

export function buildExtensions(hooks: EditorHooks, placeholder = 'Start writing, or type / for commands') {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: 'https',
        protocols: ['page', 'file'],
        isAllowedUri: (url, ctx) => /^(page|file):[A-Za-z0-9_-]+$/.test(url) || ctx.defaultValidate(url),
      },
    }),
    Placeholder.configure({ placeholder, showOnlyCurrent: true }),
    CharacterCount,
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    FileImage,
    Markdown.configure({ indentation: { style: 'space', size: 2 } }),
    menuExtension('slashMenu', '/', (q) => filter(slashItems(hooks), q), true),
    menuExtension('emojiMenu', ':', (q) => emojiItems(q)),
  ];
}
