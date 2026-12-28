import type { Sheet, SongSummary } from './sheet.ts';

export type Role = 'musician' | 'singer';
export type Person = { id: string; name: string; role: Role; isHost: boolean; coLeader: boolean; sharing: boolean };
export type QueueEntry = { id: string; title: string; artist: string; key: string | null; addedBy: string; mine: boolean };
/** Song content is sent once per entry. For singers it has no chords. */
export type EntrySong = { sourceKey: string | null; tempo: string; notes: string; sheet: Sheet };
export type RoomState = {
  code: string; name: string; me: Person; canLead: boolean; signedIn: boolean;
  currentId: string | null; queue: QueueEntry[]; people: Person[];
};
export type LibrarySong = SongSummary & { ownerId: number; owner: string };
export type RoomInfo = { status: 'open' | 'ended'; code: string; name: string; host: string; isHost: boolean; joinUrl: string };

export type ServerMessage =
  | { type: 'state'; state: RoomState; songs: Record<string, EntrySong>; reset?: boolean }
  | { type: 'joined'; token: string }
  | { type: 'notice'; text: string }
  | { type: 'closed'; reason: 'ended' | 'removed' | 'missing' }
  | { type: 'reply'; re: number; data?: any; error?: string };
