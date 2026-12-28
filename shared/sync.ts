import type { SongData } from './sheet.ts';

/**
 * How a device and the server exchange libraries.
 *
 * Every song and setlist has a `uid` made by whichever side created it, so it can exist before it is uploaded.
 * Each account has a counter that goes up with every change; a record's `rev` is the counter's value when it last changed.
 * A device sends its unsent changes and the last counter value it saw, and gets back everything newer.
 */
export type SetlistData = { name: string; items: { song: string; key: string | null }[] };
export type Change = { uid: string; base: number; createdAt?: number } &
  ({ kind: 'song'; data: SongData | null } | { kind: 'setlist'; data: SetlistData | null }); // null means deleted
export type SyncRequest = { device: string; since: number; changes: Change[] };

export type Result = { uid: string; status: 'ok' | 'conflict' | 'rejected'; message?: string };
type Row = { uid: string; id: number; rev: number; at: number };
export type SyncResponse = {
  rev: number;
  /** Everything was sent, not only what is newer. */
  full: boolean;
  results: Result[];
  songs: (Row & { data: SongData })[];
  setlists: (Row & { data: SetlistData })[];
  deleted: string[];
};
export type Status = { version: string; inviteOnly: boolean };
export const isUid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
