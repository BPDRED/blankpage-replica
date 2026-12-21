import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

// ---------- toasts ----------

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
let toastSeq = 0;

export function toast(text: string, action?: Toast['action'], ms = 5000) {
  const t = { id: ++toastSeq, text, action };
  toasts = [...toasts, t];
  toastListeners.forEach((l) => l());
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    toastListeners.forEach((l) => l());
  }, ms);
}

export function ToastHost() {
  const list = useSyncExternalStore(
    (cb) => {
      toastListeners.add(cb);
      return () => toastListeners.delete(cb);
    },
    () => toasts,
  );
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          {t.action && (
            <button
              className="link-btn"
              onClick={() => {
                t.action!.run();
                toasts = toasts.filter((x) => x.id !== t.id);
                toastListeners.forEach((l) => l());
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- prompt / confirm dialogs ----------

interface AskField {
  name: string;
  label: string;
  type?: 'text' | 'password' | 'number';
  value?: string;
  placeholder?: string;
}
interface AskOptions {
  title: string;
  text?: string;
  fields?: AskField[];
  confirm?: string;
  danger?: boolean;
  validate?: (values: Record<string, string>) => string | null;
}
interface PendingAsk extends AskOptions {
  resolve: (v: Record<string, string> | null) => void;
}
let pending: PendingAsk | null = null;
const askListeners = new Set<() => void>();

/** Show a small dialog. Resolves with the field values, or null when cancelled. */
export function ask(opts: AskOptions): Promise<Record<string, string> | null> {
  return new Promise((resolve) => {
    pending = { ...opts, resolve };
    askListeners.forEach((l) => l());
  });
}

export async function askText(title: string, value = '', label = 'Name', confirm = 'Save') {
  const r = await ask({ title, fields: [{ name: 'v', label, value }], confirm });
  return r ? r.v.trim() : null;
}

export async function confirmDialog(title: string, text: string, confirm = 'Delete', danger = true) {
  return !!(await ask({ title, text, confirm, danger }));
}

export function AskHost() {
  const p = useSyncExternalStore(
    (cb) => {
      askListeners.add(cb);
      return () => askListeners.delete(cb);
    },
    () => pending,
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (p) {
      setValues(Object.fromEntries((p.fields ?? []).map((f) => [f.name, f.value ?? ''])));
      setError(null);
    }
  }, [p]);
  if (!p) return null;
  const close = (v: Record<string, string> | null) => {
    pending = null;
    askListeners.forEach((l) => l());
    p.resolve(v);
  };
  const submit = () => {
    const err = p.validate?.(values) ?? null;
    if (err) return setError(err);
    close(values);
  };
  return (
    <Dialog title={p.title} onClose={() => close(null)} small>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {p.text && <p className="muted">{p.text}</p>}
        {(p.fields ?? []).map((f, i) => (
          <label key={f.name} className="field">
            <span>{f.label}</span>
            <input
              autoFocus={i === 0}
              type={f.type ?? 'text'}
              value={values[f.name] ?? ''}
              placeholder={f.placeholder}
              onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
            />
          </label>
        ))}
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={() => close(null)}>
            Cancel
          </button>
          <button type="submit" className={p.danger ? 'btn danger' : 'btn primary'} autoFocus={!p.fields?.length}>
            {p.confirm ?? 'OK'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------- dialog ----------

export function Dialog(props: { title?: string; onClose: () => void; children: ReactNode; small?: boolean; wide?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [props.onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div ref={ref} className={`dialog ${props.small ? 'small' : ''} ${props.wide ? 'wide' : ''} ${props.className ?? ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        {props.title && (
          <div className="dialog-head">
            <h2>{props.title}</h2>
            <button className="icon-btn" aria-label="Close" onClick={props.onClose}>
              ✕
            </button>
          </div>
        )}
        {props.children}
      </div>
    </div>
  );
}

// ---------- dropdown menu ----------

export interface MenuEntry {
  label?: string;
  hint?: string;
  icon?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  divider?: boolean;
  heading?: string;
  submenu?: MenuEntry[];
  onClick?: () => void;
}

export function Menu(props: { entries: MenuEntry[]; anchor: DOMRect; onClose: () => void; align?: 'left' | 'right' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState<{ entries: MenuEntry[]; rect: DOMRect } | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 });
  useEffect(() => {
    const el = ref.current!;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = props.align === 'right' ? props.anchor.right - w : props.anchor.left;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    let top = props.anchor.bottom + 4;
    if (top + h > window.innerHeight - 8) top = Math.max(8, props.anchor.top - h - 4);
    setPos({ left, top });
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [props.anchor, props.align]);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.dropdown')) props.onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        props.onClose();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    setTimeout(() => window.addEventListener('mousedown', onDown), 0);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [props.onClose]);
  return (
    <>
      <div ref={ref} className="dropdown" style={pos} role="menu">
        {props.entries.map((e, i) =>
          e.divider ? (
            <div key={i} className="menu-divider" />
          ) : e.heading ? (
            <div key={i} className="menu-heading">
              {e.heading}
            </div>
          ) : (
            <button
              key={i}
              role="menuitem"
              className={`dd-item ${e.danger ? 'danger' : ''}`}
              disabled={e.disabled}
              onMouseEnter={(ev) => setSub(e.submenu ? { entries: e.submenu, rect: ev.currentTarget.getBoundingClientRect() } : null)}
              onClick={(ev) => {
                if (e.submenu) {
                  setSub({ entries: e.submenu, rect: ev.currentTarget.getBoundingClientRect() });
                  return;
                }
                props.onClose();
                e.onClick?.();
              }}
            >
              <span className="dd-icon">{e.checked !== undefined ? (e.checked ? '✓' : '') : e.icon}</span>
              <span className="dd-label">{e.label}</span>
              <span className="dd-hint">{e.submenu ? '›' : e.hint}</span>
            </button>
          ),
        )}
      </div>
      {sub && (
        <Menu
          entries={sub.entries}
          anchor={new DOMRect(sub.rect.right - 4, sub.rect.top - 4, 0, 0)}
          onClose={() => {
            setSub(null);
            props.onClose();
          }}
        />
      )}
    </>
  );
}

export function useMenu() {
  const [menu, setMenu] = useState<{ entries: MenuEntry[]; anchor: DOMRect; align?: 'left' | 'right' } | null>(null);
  const node = menu ? <Menu {...menu} onClose={() => setMenu(null)} /> : null;
  const open = (el: Element | DOMRect, entries: MenuEntry[], align: 'left' | 'right' = 'left') =>
    setMenu({ entries, anchor: el instanceof DOMRect ? el : el.getBoundingClientRect(), align });
  return { open, node, close: () => setMenu(null) };
}

export function Kbd({ keys }: { keys: string }) {
  return keys ? <kbd>{keys}</kbd> : null;
}
