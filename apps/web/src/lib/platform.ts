/** Small bridge to native features when running inside the Android (Capacitor) or desktop (Tauri) app. */

declare global {
  interface Window {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: Record<string, any> };
    __TAURI__?: any;
    __TAURI_INTERNALS__?: unknown;
  }
}

export const isAndroidApp = () => !!window.Capacitor?.isNativePlatform?.() && window.Capacitor?.getPlatform?.() === 'android';
export const isDesktopApp = () => !!window.__TAURI_INTERNALS__ || !!window.__TAURI__;
export const platformName = () => (isAndroidApp() ? 'Android app' : isDesktopApp() ? 'Desktop app' : 'Web');

/** Save a file: native save dialog in the desktop app, share sheet/download elsewhere. */
export async function saveBlob(blob: Blob, name: string) {
  const fs = window.Capacitor?.Plugins?.Filesystem;
  if (isAndroidApp() && fs) {
    const data = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res((r.result as string).split(',')[1]);
      r.readAsDataURL(blob);
    });
    await fs.writeFile({ path: name, data, directory: 'DOCUMENTS', recursive: true });
    return;
  }
  const tauri = window.__TAURI__;
  if (isDesktopApp() && tauri?.dialog?.save && tauri?.fs?.writeFile) {
    const path = await tauri.dialog.save({ defaultPath: name });
    if (path) await tauri.fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
