import { useSyncExternalStore } from 'react';

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  font: 'sans' | 'serif' | 'mono';
  size: 'small' | 'regular' | 'large';
  markdownMode: boolean;
  showCounter: boolean;
  showToolbar: boolean;
  spellcheck: boolean;
  focusMode: boolean;
  sidebarOpen: boolean;
  syncUrl: string;
  syncToken: string;
  /** Minutes between background syncs. */
  syncEvery: number;
  deviceName: string;
  lastPageId: string | null;
}

const KEY = 'bp.settings';

const defaults: Settings = {
  theme: 'system',
  font: 'sans',
  size: 'regular',
  markdownMode: false,
  showCounter: false,
  showToolbar: false,
  spellcheck: true,
  focusMode: false,
  sidebarOpen: typeof window !== 'undefined' ? window.innerWidth > 760 : true,
  syncUrl: '',
  syncToken: '',
  syncEvery: 3,
  deviceName: '',
  lastPageId: null,
};

function load(): Settings {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...defaults };
  }
}

let current = load();
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  return current;
}

export function setSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  applyTheme();
  listeners.forEach((l) => l());
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

export function applyTheme() {
  const t = current.theme;
  const dark = t === 'dark' || (t === 'system' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.font = current.font;
  root.dataset.size = current.size;
}

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const modKey = isMac ? '⌘' : 'Ctrl';
