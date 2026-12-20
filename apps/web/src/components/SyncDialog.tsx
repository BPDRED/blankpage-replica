import { useState } from 'react';
import { db, setMeta } from '../lib/db';
import { exportAll, exportLocalBackup } from '../lib/export';
import { importFiles } from '../lib/actions';
import { getSettings, setSettings, useSettings } from '../lib/settings';
import { syncNow, useSyncState } from '../lib/sync';
import { platformName } from '../lib/platform';
import { Dialog, confirmDialog, toast } from './ui';

export function SyncDialog(props: { onClose: () => void; restartLoop: () => void }) {
  const s = useSettings();
  const state = useSyncState();
  const [url, setUrl] = useState(s.syncUrl);
  const [token, setToken] = useState(s.syncToken);
  const [testing, setTesting] = useState<string | null>(null);

  const test = async () => {
    setTesting('Checking…');
    try {
      const base = url.replace(/\/+$/, '');
      const res = await fetch(`${base}/api/sync/pull?cursor=0&limit=1`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: token ? 'omit' : 'include' });
      setTesting(res.ok ? 'Connected.' : res.status === 401 ? 'The server refused the token.' : `The server answered ${res.status}.`);
    } catch {
      setTesting('Could not reach the server.');
    }
  };

  const save = async () => {
    const changed = url.replace(/\/+$/, '') !== getSettings().syncUrl;
    if (changed && getSettings().syncUrl) {
      if (!(await confirmDialog('Switch sync server?', 'Pages on this device will be uploaded to the new server on the next sync. Nothing is deleted.', 'Switch', false))) return;
      // Re-send everything to the new server.
      await db.records.toCollection().modify((r) => {
        r.rev = 0;
        r.base = null;
        r.dirty = true;
        r.d = 1;
      });
      await setMeta('cursor', 0);
      await db.files.toCollection().modify({ uploaded: 0 });
    } else if (changed) {
      await setMeta('cursor', 0);
    }
    setSettings({ syncUrl: url.trim().replace(/\/+$/, ''), syncToken: token.trim() });
    props.restartLoop();
    void syncNow();
    toast(url ? 'Sync settings saved' : 'Sync turned off: pages stay on this device');
  };

  const resetDevice = async () => {
    const dirty = await db.records.where('d').equals(1).count();
    const ok = await confirmDialog(
      'Re-download everything?',
      dirty
        ? `This device has ${dirty} change${dirty > 1 ? 's' : ''} not synced yet. A backup file is downloaded first, then the local copy is rebuilt from your sync server.`
        : 'A backup file is downloaded first, then the local copy is rebuilt from your sync server.',
      'Rebuild',
      true,
    );
    if (!ok) return;
    await exportLocalBackup();
    await db.records.where('d').equals(0).delete();
    await setMeta('cursor', 0);
    await syncNow();
    toast('This device was rebuilt from the sync server.');
  };

  return (
    <Dialog title="Sync and data" onClose={props.onClose}>
      <section className="settings-section">
        <h3>Sync</h3>
        <p className="muted small">
          Pages are always saved on this device first and work with no internet. Add your sync server to keep phone, computer and web in step. Status: <b>{state.kind === 'local' ? 'this device only' : state.kind}</b>
          {state.kind === 'error' ? ` (${state.message})` : ''}.
        </p>
        <label className="field">
          <span>Sync server address</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com  or  http://localhost:8787" />
        </label>
        <label className="field">
          <span>Sync token (leave empty when using Cloudflare Access in the browser)</span>
          <input value={token} type="password" onChange={(e) => setToken(e.target.value)} placeholder="Token from your server" autoComplete="off" />
        </label>
        <label className="field inline">
          <span>Sync every</span>
          <select value={s.syncEvery} onChange={(e) => (setSettings({ syncEvery: Number(e.target.value) }), props.restartLoop())}>
            {[1, 3, 5, 15].map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
        <div className="row-gap">
          <button className="btn" onClick={test} disabled={!url}>
            Test
          </button>
          <button className="btn primary" onClick={save}>
            Save
          </button>
          <button className="btn" onClick={() => void syncNow()} disabled={!s.syncUrl}>
            Sync now
          </button>
          {testing && <span className="muted small">{testing}</span>}
        </div>
      </section>

      <section className="settings-section">
        <h3>Your pages</h3>
        <div className="row-gap">
          <button className="btn" onClick={() => void exportAll()}>
            Export all pages (.zip)
          </button>
          <label className="btn">
            Import Markdown files
            <input
              type="file"
              accept=".md,.markdown,.txt,text/*"
              multiple
              hidden
              onChange={async (e) => {
                const ids = await importFiles(Array.from(e.target.files ?? []), null);
                toast(`Imported ${ids.length} page${ids.length === 1 ? '' : 's'}`);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        <p className="muted small">You can also drop .md or .txt files on the page list.</p>
      </section>

      <section className="settings-section">
        <h3>Recovery</h3>
        <p className="muted small">If this device's data ever looks wrong, download a backup of it, or rebuild it from your sync server.</p>
        <div className="row-gap">
          <button className="btn" onClick={() => void exportLocalBackup()}>
            Download local backup
          </button>
          <button className="btn danger" onClick={resetDevice} disabled={!s.syncUrl}>
            Rebuild from server
          </button>
        </div>
      </section>
      <p className="muted small">
        Running as: {platformName()} · version {__APP_VERSION__}
      </p>
    </Dialog>
  );
}

declare global {
  const __APP_VERSION__: string;
}
