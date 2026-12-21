import type { AnyData, Kind, ServerRecord } from './model';

export interface PushChange {
  kind: Kind;
  id: string;
  /** The server rev this change was based on (0 for a new record). */
  baseRev: number;
  data: AnyData;
}

export interface PushRequest {
  deviceId: string;
  changes: PushChange[];
}

export type PushResult =
  | { id: string; kind: Kind; status: 'accepted'; rev: number }
  /** The server has a newer copy; the client must merge or mark a conflict. */
  | { id: string; kind: Kind; status: 'stale'; current: ServerRecord };

export interface PushResponse {
  results: PushResult[];
}

export interface PullResponse {
  records: ServerRecord[];
  cursor: number;
  more: boolean;
}

export interface Transport {
  push(req: PushRequest): Promise<PushResponse>;
  pull(cursor: number, limit?: number): Promise<PullResponse>;
}
