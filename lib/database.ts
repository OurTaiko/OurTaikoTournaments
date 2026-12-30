import type { TournamentPeople } from './tournament-people';
import type { SongLibrary } from './song-library';
import type { CenturyLinkSongLibrary } from './centurylink-song-library';

/** `body` is the serialized whole-event state; its inner revision always equals `revision`. */
export type TournamentRow = { id: string; revision: number; body: string };
export type BackupInfo = { id: string; createdAt: string; actor: string };
export type SessionRow = { id: string; body: string; expires: number };
export type StoredSongLibrary = SongLibrary | CenturyLinkSongLibrary;
export interface Database {
  ping(): Promise<void>;
  getSongLibrary(id: string): Promise<StoredSongLibrary | null>;
  /** Create-if-absent: an existing library is never overwritten. */
  createSongLibrary(library: StoredSongLibrary): Promise<void>;
  getTournament(id: string): Promise<TournamentRow | null>;
  getTournamentPeople(id: string): Promise<TournamentPeople | null>;
  /** Create-if-absent: an existing event is never overwritten. */
  createTournament(row: TournamentRow, people?: TournamentPeople): Promise<void>;
  /** Compare-and-swap on the event revision; false means someone else committed first. */
  updateTournament(row: TournamentRow, previous: number): Promise<boolean>;
  /** Same CAS, with the replaced row saved to tournament_backups in the same transaction. */
  updateTournamentWithBackup(row: TournamentRow, previous: number, backup: BackupInfo): Promise<boolean>;
  /** Maintenance only: CAS on the event revision, with the previous list backed up. */
  updateTournamentPeople(id: string, people: TournamentPeople, previous: number): Promise<boolean>;
  saveSession(row: SessionRow): Promise<void>;
  getSession(id: string, now: number): Promise<SessionRow | null>;
  updateSession(id: string, previousBody: string, body: string, now: number): Promise<boolean>;
  deleteSession(id: string, previousBody?: string): Promise<boolean>;
}
