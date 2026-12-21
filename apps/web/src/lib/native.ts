import { getSettings, setSettings } from './settings';
import { isAndroidApp, isDesktopApp } from './platform';

/** Android back button and desktop menu/quick-capture wiring. Does nothing on the web. */
export function setupNativeApp() {
  if (isAndroidApp()) {
    const AppPlugin = window.Capacitor?.Plugins?.App;
    AppPlugin?.addListener?.('backButton', () => {
      const overlay = document.querySelector('.overlay, .dropdown, .popup-menu');
      const panel = document.querySelector('.side-panel');
      if (overlay || panel || document.querySelector('.preview')) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } else if (getSettings().sidebarOpen && window.innerWidth <= 760) {
        setSettings({ sidebarOpen: false });
      } else {
        AppPlugin.minimizeApp?.();
      }
    });
    // Sync when the app comes back to the foreground.
    AppPlugin?.addListener?.('resume', () => window.dispatchEvent(new Event('focus')));
  }

  if (isDesktopApp()) {
    const tauri = window.__TAURI__;
    // Listen on this window only, so a menu command reaches the window it was meant for.
    const win = tauri?.webviewWindow?.getCurrentWebviewWindow?.();
    const listen = win ? win.listen.bind(win) : tauri?.event?.listen;
    listen?.('quick-capture', () => window.dispatchEvent(new CustomEvent('bp:new-page')));
    listen?.('menu', (e: { payload: string }) => window.dispatchEvent(new CustomEvent('bp:menu', { detail: e.payload })));
    // Open web links in the default browser instead of inside the app.
    const open = window.open.bind(window);
    window.open = ((url?: string | URL, target?: string, features?: string) => {
      const u = String(url ?? '');
      if (/^https?:|^mailto:/i.test(u) && tauri?.opener?.openUrl) {
        void tauri.opener.openUrl(u);
        return null;
      }
      return open(url, target, features);
    }) as typeof window.open;
    document.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest?.('a[target="_blank"]') as HTMLAnchorElement | null;
      if (a && /^https?:/i.test(a.href) && tauri?.opener?.openUrl) {
        e.preventDefault();
        void tauri.opener.openUrl(a.href);
      }
    });
  }
}
