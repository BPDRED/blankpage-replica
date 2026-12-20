import {
  handlePull,
  handlePush,
  localWrite,
  MemoryLocalStore,
  MemoryServerStore,
  newFolder,
  newPage,
  SyncEngine,
  type FolderData,
  type PageData,
  type Transport,
} from '../src';

export class OfflineError extends Error {}

export function makeServer() {
  return new MemoryServerStore();
}

/** A simulated device with its own local store, clock and network switch. */
export class Device {
  store = new MemoryLocalStore();
  online = true;
  clockOffset = 0;
  engine: SyncEngine;
  constructor(public server: MemoryServerStore, public name: string) {
    const transport: Transport = {
      push: async (req) => {
        if (!this.online) throw new OfflineError('offline');
        return structuredClone(await handlePush(server, structuredClone(req)));
      },
      pull: async (cursor, limit) => {
        if (!this.online) throw new OfflineError('offline');
        return structuredClone(await handlePull(server, cursor, limit ?? 2));
      },
    };
    this.engine = new SyncEngine(this.store, transport, name, () => this.now());
  }
  now() {
    return 1_700_000_000_000 + this.clockOffset;
  }
  sync() {
    return this.engine.sync();
  }
  async createPage(id: string, body: string, extra: Partial<PageData> = {}) {
    return localWrite<PageData>(this.store, 'page', id, () => newPage(this.now(), { body, ...extra }));
  }
  async editPage(id: string, fn: (p: PageData) => Partial<PageData>) {
    return localWrite<PageData>(this.store, 'page', id, (p) => ({ ...p!, ...fn(p!), updatedAt: this.now() }));
  }
  async createFolder(id: string, name: string, parentId: string | null = null) {
    return localWrite<FolderData>(this.store, 'folder', id, () => newFolder(this.now(), name, parentId));
  }
  async editFolder(id: string, fn: (f: FolderData) => Partial<FolderData>) {
    return localWrite<FolderData>(this.store, 'folder', id, (f) => ({ ...f!, ...fn(f!), updatedAt: this.now() }));
  }
  async page(id: string) {
    return (await this.store.get('page', id))!;
  }
  async folder(id: string) {
    return (await this.store.get('folder', id))!;
  }
}
