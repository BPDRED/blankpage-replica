import { isMac } from './settings';

export type CommandId =
  | 'newPage' | 'dictate' | 'preview' | 'share'
  | 'focus' | 'fullscreen' | 'toggleTheme' | 'markdownMode' | 'counter' | 'toolbar' | 'spellcheck'
  | 'search' | 'sidebar' | 'settings' | 'shortcuts' | 'history' | 'deletePages' | 'newFolder' | 'lock';

export interface Shortcut {
  id: CommandId;
  group: 'Page' | 'View' | 'Go to';
  label: string;
  /** e.g. "mod+shift+o"; empty = no key. */
  keys: string;
}

/** Same set as blank.page (Cmd on Mac, Ctrl elsewhere), plus folders and locking. */
export const SHORTCUTS: Shortcut[] = [
  { id: 'newPage', group: 'Page', label: 'New page', keys: 'mod+shift+o' },
  { id: 'dictate', group: 'Page', label: 'Dictate', keys: 'mod+d' },
  { id: 'preview', group: 'Page', label: 'Preview', keys: 'mod+p' },
  { id: 'share', group: 'Page', label: 'Share', keys: 'mod+shift+s' },
  { id: 'lock', group: 'Page', label: 'Lock page', keys: '' },
  { id: 'focus', group: 'View', label: 'Focus mode', keys: 'mod+.' },
  { id: 'fullscreen', group: 'View', label: 'Full screen', keys: 'mod+shift+f' },
  { id: 'toggleTheme', group: 'View', label: 'Toggle theme', keys: 'mod+shift+e' },
  { id: 'markdownMode', group: 'View', label: 'Markdown mode', keys: 'mod+shift+m' },
  { id: 'counter', group: 'View', label: 'Show counter', keys: 'mod+shift+y' },
  { id: 'toolbar', group: 'View', label: 'Show formatting', keys: 'mod+shift+l' },
  { id: 'spellcheck', group: 'View', label: 'Show spellcheck', keys: '' },
  { id: 'search', group: 'Go to', label: 'Search', keys: 'mod+k' },
  { id: 'sidebar', group: 'Go to', label: 'Pages', keys: 'mod+s' },
  { id: 'settings', group: 'Go to', label: 'Settings', keys: 'mod+shift+,' },
  { id: 'shortcuts', group: 'Go to', label: 'Shortcuts', keys: 'mod+shift+k' },
  { id: 'history', group: 'Go to', label: 'Version history', keys: 'mod+shift+h' },
  { id: 'newFolder', group: 'Go to', label: 'New folder', keys: 'mod+shift+n' },
  { id: 'deletePages', group: 'Go to', label: 'Delete pages', keys: '' },
];

/** Editor shortcuts shown in the panel (handled by the editor itself). */
export const EDITOR_SHORTCUTS: Array<[string, string]> = [
  ['Bold', 'mod+b'],
  ['Italic', 'mod+i'],
  ['Underline', 'mod+u'],
  ['Strikethrough', 'mod+shift+x'],
  ['Link', 'mod+shift+u'],
  ['Heading 1 / 2 / 3', 'mod+alt+1/2/3'],
  ['Checklist', 'mod+shift+9'],
  ['Indent / outdent', 'tab / shift+tab'],
];

export function prettyKeys(keys: string): string {
  if (!keys) return '';
  return keys
    .split('+')
    .map((k) => {
      if (k === 'mod') return isMac ? '⌘' : 'Ctrl';
      if (k === 'shift') return isMac ? '⇧' : 'Shift';
      if (k === 'alt') return isMac ? '⌥' : 'Alt';
      return k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1);
    })
    .join(isMac ? '' : '+');
}

export function matches(e: KeyboardEvent, keys: string): boolean {
  if (!keys) return false;
  const parts = keys.split('+');
  const key = parts[parts.length - 1];
  const mod = parts.includes('mod');
  const shift = parts.includes('shift');
  const alt = parts.includes('alt');
  const modDown = isMac ? e.metaKey : e.ctrlKey;
  if (mod !== modDown || shift !== e.shiftKey || alt !== e.altKey) return false;
  if (isMac ? e.ctrlKey : e.metaKey) return false;
  const k = e.key.toLowerCase();
  // With Shift held, "," and "." may arrive as "<" and ">".
  const alias: Record<string, string> = { '<': ',', '>': '.' };
  return k === key || alias[k] === key || e.code === `Key${key.toUpperCase()}` || (key === '.' && e.code === 'Period') || (key === ',' && e.code === 'Comma');
}
