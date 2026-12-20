import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor as TEditor } from '@tiptap/react';
import { countWords } from '@bp/core';
import { buildExtensions, type EditorHooks } from '../lib/editorExtensions';
import { saveFile, fileInfo, fileUrl, isImage } from '../lib/files';
import { savePageBody, saveLockedBody, sessionPassword, unlockForSession, type PageRec } from '../lib/actions';
import { startDictation, type Dictation } from '../lib/dictation';
import { useSettings } from '../lib/settings';
import { toast } from './ui';

export interface EditorHandle {
  editor: TEditor | null;
  toggleDictation: () => void;
  insertFiles: (files: File[]) => Promise<void>;
  promptLink: () => void;
  focus: () => void;
}

interface Props {
  page: PageRec;
  hooks: Omit<EditorHooks, 'dictate' | 'pickImage' | 'pickFile' | 'promptLink'>;
  onOpenPage: (id: string) => void;
  onTyping: () => void;
  onStats: (s: { words: number; chars: number }) => void;
}

function emptyMd(md: string) {
  return md.replace(/&nbsp;|\u00a0/g, '').trim() === '' ? '' : md.replace(/\n+$/, '');
}

export const Editor = forwardRef<EditorHandle, Props>(function Editor({ page, hooks, onOpenPage, onTyping, onStats }, ref) {
  const settings = useSettings();
  const pageId = page.id;
  const locked = page.data.locked;
  const [plain, setPlain] = useState<string | null>(null); // decrypted text of a locked page
  const lastSaved = useRef<string>(page.data.body);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dictation = useRef<Dictation | null>(null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const imageInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const handleRef = useRef<EditorHandle | null>(null);

  const visibleBody = locked ? plain : page.data.body;

  const persist = (md: string) => {
    clearTimeout(saveTimer.current);
    const delay = locked ? 1200 : 300;
    saveTimer.current = setTimeout(() => {
      lastSaved.current = md;
      if (locked) void saveLockedBody(pageId, md);
      else void savePageBody(pageId, md);
    }, delay);
  };

  const flush = () => {
    if (!saveTimer.current) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    const md = editorRef.current ? emptyMd(editorRef.current.getMarkdown()) : null;
    if (md != null && !settings.markdownMode && md !== lastSaved.current) {
      lastSaved.current = md;
      if (locked) void saveLockedBody(pageId, md);
      else void savePageBody(pageId, md);
    }
  };

  const extensions = useMemo(
    () =>
      buildExtensions({
        ...hooks,
        dictate: () => handleRef.current?.toggleDictation(),
        pickImage: () => imageInput.current?.click(),
        pickFile: () => fileInput.current?.click(),
        promptLink: () => handleRef.current?.promptLink(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const editorRef = useRef<TEditor | null>(null);
  const editor = useEditor({
    extensions,
    content: '',
    autofocus: false,
    editorProps: {
      attributes: { class: 'prose', spellcheck: String(settings.spellcheck) },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (files.length) {
          void handleRef.current?.insertFiles(files);
          return true;
        }
        // Paste a URL over selected text: make it a link.
        const text = event.clipboardData?.getData('text/plain')?.trim() ?? '';
        const ed = editorRef.current;
        if (ed && !ed.state.selection.empty && /^(https?:\/\/|mailto:)\S+$/i.test(text)) {
          ed.chain().focus().extendMarkRange('link').setLink({ href: text }).run();
          return true;
        }
        return false;
      },
      handleDrop: (_view, event, _slice, moved) => {
        if (moved) return false;
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (!files.length) return false;
        event.preventDefault();
        void handleRef.current?.insertFiles(files);
        return true;
      },
      handleClickOn: (_view, _pos, _node, _nodePos, event) => {
        const a = (event.target as HTMLElement).closest('a');
        if (!a) return false;
        const href = a.getAttribute('href') ?? '';
        if (href.startsWith('page:')) {
          event.preventDefault();
          onOpenPage(href.slice(5));
          return true;
        }
        if (href.startsWith('file:')) {
          event.preventDefault();
          void fileUrl(href.slice(5)).then((u) => (u ? window.open(u, '_blank') : toast('This file has not been downloaded to this device yet.')));
          return true;
        }
        if ((event as MouseEvent).metaKey || (event as MouseEvent).ctrlKey) {
          window.open(href, '_blank', 'noopener');
          return true;
        }
        return false;
      },
      handleKeyDown: (_v, e) => {
        if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1) onTyping();
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      const md = emptyMd(editor.getMarkdown());
      const s = editor.storage.characterCount;
      onStats({ words: s.words(), chars: s.characters() });
      if (md !== lastSaved.current) persist(md);
    },
  });
  editorRef.current = editor;

  // Load the page into the editor when switching pages (or once a locked page is unlocked).
  useEffect(() => {
    if (!editor) return;
    const body = visibleBody ?? '';
    lastSaved.current = body;
    editor.commands.setContent(body, { contentType: 'markdown', emitUpdate: false });
    const s = editor.storage.characterCount;
    onStats({ words: s.words(), chars: s.characters() });
    if (!body) setTimeout(() => editor.commands.focus('end'), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, pageId, plain === null]);

  // Text changed elsewhere (sync, conflict resolution, history restore): show it.
  useEffect(() => {
    if (!editor || locked) return;
    const body = page.data.body;
    if (body === lastSaved.current) return;
    if (emptyMd(editor.getMarkdown()) === body) {
      lastSaved.current = body;
      return;
    }
    clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    lastSaved.current = body;
    const { from } = editor.state.selection;
    editor.commands.setContent(body, { contentType: 'markdown', emitUpdate: false });
    const max = editor.state.doc.content.size;
    editor.commands.setTextSelection(Math.min(from, max - 1 > 0 ? max - 1 : 1));
  }, [editor, page.data.body, locked]);

  // Save pending text when leaving the page or the app.
  useEffect(() => {
    const onHide = () => flush();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      flush();
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, editor]);

  useEffect(() => {
    editor?.setOptions({ editorProps: { attributes: { class: 'prose', spellcheck: String(settings.spellcheck) } } });
  }, [editor, settings.spellcheck]);

  useEffect(() => {
    setPlain(locked ? null : null);
    if (locked && sessionPassword(pageId)) void unlockForSession(pageId, sessionPassword(pageId)!).then(setPlain);
  }, [pageId, locked]);

  const handle: EditorHandle = {
    editor,
    focus: () => editor?.commands.focus(),
    toggleDictation: () => {
      if (dictation.current) {
        dictation.current.stop();
        return;
      }
      setListening(true);
      void startDictation(
        (text, final) => {
          if (final) {
            setInterim('');
            const t = text.trim();
            if (!t) return;
            const ed = editorRef.current!;
            const before = ed.state.doc.textBetween(Math.max(0, ed.state.selection.from - 1), ed.state.selection.from);
            const sentence = t[0].toUpperCase() + t.slice(1);
            const needsCap = !before || /[.!?]\s*$/.test(before) || before === '\n';
            ed.chain().focus().insertContent((before && !/\s$/.test(before) ? ' ' : '') + (needsCap ? sentence : t)).run();
          } else setInterim(text);
        },
        (err) => {
          dictation.current = null;
          setListening(false);
          setInterim('');
          if (err) toast(err);
        },
      ).then((d) => (dictation.current = d));
    },
    insertFiles: async (files: File[]) => {
      const ed = editorRef.current;
      if (!ed) return;
      for (const f of files) {
        if (f.size > 25 * 1024 * 1024) {
          toast(`${f.name} is larger than 25 MB.`);
          continue;
        }
        const id = await saveFile(f, f.name);
        if (isImage(f.type)) ed.chain().focus().setImage({ src: `file:${id}`, alt: f.name }).run();
        else
          ed.chain()
            .focus()
            .insertContent([
              { type: 'text', text: `📎 ${f.name}`, marks: [{ type: 'link', attrs: { href: `file:${id}` } }] },
              { type: 'text', text: ' ' },
            ])
            .run();
      }
    },
    promptLink: () => {
      const ed = editorRef.current;
      if (!ed) return;
      const prev = ed.getAttributes('link').href ?? '';
      const url = window.prompt('Link URL', prev);
      if (url === null) return;
      if (url === '') ed.chain().focus().extendMarkRange('link').unsetLink().run();
      else ed.chain().focus().extendMarkRange('link').setLink({ href: /^[a-z]+:/i.test(url) ? url : `https://${url}` }).run();
    },
  };
  handleRef.current = handle;
  useImperativeHandle(ref, () => handle);

  // Editor-level shortcuts not covered by the extensions.
  useEffect(() => {
    if (!editor) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || !editor.isFocused) return;
      if (e.shiftKey && e.key.toLowerCase() === 'u') {
        e.preventDefault();
        handle.promptLink();
      } else if (e.altKey && ['1', '2', '3'].includes(e.key) || (e.altKey && /Digit[123]/.test(e.code))) {
        e.preventDefault();
        const level = Number(e.code.slice(-1)) as 1 | 2 | 3;
        editor.chain().focus().toggleHeading({ level }).run();
      } else if (e.shiftKey && e.code === 'Digit9') {
        e.preventDefault();
        editor.chain().focus().toggleTaskList().run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (locked && plain === null) return <UnlockForm pageId={pageId} title={page.data.body.split('\n')[0]} onUnlock={setPlain} />;

  return (
    <div className="editor-wrap">
      {settings.markdownMode ? (
        <MarkdownArea
          value={visibleBody ?? ''}
          spellcheck={settings.spellcheck}
          onChange={(md) => {
            onTyping();
            onStats({ words: countWords(md), chars: md.length });
            persist(md);
            if (editor) editor.commands.setContent(md, { contentType: 'markdown', emitUpdate: false });
          }}
        />
      ) : (
        <EditorContent editor={editor} className="editor" />
      )}
      {listening && (
        <div className="dictation-bubble" role="status">
          <span className="rec-dot" /> {interim || 'Listening…'}
          <button className="link-btn" onClick={() => dictation.current?.stop()}>
            Stop
          </button>
        </div>
      )}
      <input ref={imageInput} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && void handle.insertFiles(Array.from(e.target.files)).then(() => (e.target.value = ''))} />
      <input ref={fileInput} type="file" multiple hidden onChange={(e) => e.target.files && void handle.insertFiles(Array.from(e.target.files)).then(() => (e.target.value = ''))} />
    </div>
  );
});

function MarkdownArea(props: { value: string; onChange: (v: string) => void; spellcheck: boolean }) {
  const [v, setV] = useState(props.value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (props.value !== v && document.activeElement !== ref.current) setV(props.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.value]);
  useEffect(() => {
    const el = ref.current!;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [v]);
  return (
    <textarea
      ref={ref}
      className="markdown-area"
      value={v}
      spellCheck={props.spellcheck}
      placeholder="Start writing in Markdown"
      onChange={(e) => {
        setV(e.target.value);
        props.onChange(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Tab') {
          e.preventDefault();
          const el = e.currentTarget;
          const s = el.selectionStart;
          const next = v.slice(0, s) + '  ' + v.slice(el.selectionEnd);
          setV(next);
          props.onChange(next);
          requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
        }
      }}
    />
  );
}

function UnlockForm(props: { pageId: string; title: string; onUnlock: (text: string) => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  return (
    <form
      className="unlock"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          props.onUnlock(await unlockForSession(props.pageId, pw));
        } catch {
          setErr('Wrong password.');
        }
      }}
    >
      <div className="lock-icon">🔒</div>
      <h2>{props.title || 'Locked page'}</h2>
      <p className="muted">This page is locked. Enter its password to read and edit it.</p>
      <input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" />
      {err && <p className="error">{err}</p>}
      <button className="btn primary" type="submit">
        Unlock
      </button>
    </form>
  );
}

export async function describeFile(id: string) {
  return fileInfo(id);
}
