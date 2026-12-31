import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import type { StoredSongLibrary, TournamentRow } from '../../lib/database';
import { parseCenturyLinkSongLibrary } from '../../lib/centurylink-song-library';
import { parseSongLibrary } from '../../lib/song-library';
import { sqliteDatabase } from '../../lib/sqlite';
import { parseTournamentPeople, type TournamentPeople } from '../../lib/tournament-people';
import { CENTURYLINK_TOURNAMENT_ID, HACHICATS_TOURNAMENT_ID } from '../../lib/tournaments';
import { joinTournament, type MatchDocument, type ParticipantDocument, type TournamentDocument } from './documents';

type Doc = Record<string, unknown> & { _id: string };
export type AtlasDump = { format: 'atlas-dump-v1'; collections: Record<string, Doc[]> };
type Backup = { id: string; tournamentId: string; revision: number; body: string; people: string | null; createdAt: string; actor: string };

const iso = (value: unknown) => value instanceof Date ? value.toISOString() : value as string;
const people = (doc: Doc): TournamentPeople => parseTournamentPeople({ organizers: doc.organizers ?? [], admins: doc.admins ?? [] });

/** The only events Atlas ever held; later ones start in SQLite. */
const atlasEvents: readonly string[] = [HACHICATS_TOURNAMENT_ID, CENTURYLINK_TOURNAMENT_ID];

/** Registered events only. Anything skipped stays in the dump and is counted in the report. */
export function convertAtlas(dump: AtlasDump) {
  if (dump?.format !== 'atlas-dump-v1' || !dump.collections) throw new Error('Not an Atlas dump');
  const rows = (name: string) => dump.collections[name] ?? [];
  const registered = (id: unknown) => atlasEvents.some(event => event === id);
  const events = atlasEvents.map(id => {
    const meta = rows('tournaments').find(doc => doc._id === id);
    if (!meta) throw new Error(`${id}: missing from the dump`);
    if (meta.schemaVersion !== 3 || 'body' in meta) throw new Error(`${id}: expected schemaVersion 3`);
    const row: TournamentRow = joinTournament(meta as unknown as TournamentDocument,
      rows('tournament_participants').filter(doc => doc.tournamentId === id) as unknown as ParticipantDocument[],
      rows('matches').filter(doc => doc.tournamentId === id) as unknown as MatchDocument[]);
    return { row, people: people(meta) };
  });
  const libraries = atlasEvents.map((id): StoredSongLibrary => {
    const doc = rows('song_libraries').find(entry => entry._id === id);
    if (!doc) throw new Error(`${id}: song library missing from the dump`);
    const { _id, ...fields } = doc;
    return 'format' in fields ? parseCenturyLinkSongLibrary({ id: _id, ...fields }) : parseSongLibrary({ id: _id, ...fields });
  });
  const backups = rows('tournament_backups').filter(doc => registered(doc.tournamentId)).map((doc): Backup => {
    // Backups made before schemaVersion 3 already hold the serialized state; keep their exact bytes.
    const body = typeof doc.body === 'string' ? doc.body : doc.snapshot ? JSON.stringify(doc.snapshot) : null;
    if (!body) throw new Error('Tournament backup without content');
    return { id: doc._id, tournamentId: doc.tournamentId as string, revision: doc.revision as number, body,
      people: 'organizers' in doc ? JSON.stringify(people(doc)) : null, createdAt: iso(doc.createdAt), actor: doc.actor as string };
  });
  const peopleBackups = rows('tournament_people_backups').filter(doc => registered(doc.tournamentId)).map(doc => ({
    id: doc._id, tournamentId: doc.tournamentId as string, revision: doc.revision as number,
    people: JSON.stringify(people(doc.snapshot as Doc)), createdAt: iso(doc.createdAt),
  }));
  const imported: Record<string, number> = {
    tournaments: events.length, song_libraries: libraries.length, tournament_backups: backups.length, tournament_people_backups: peopleBackups.length,
    tournament_participants: rows('tournament_participants').filter(doc => registered(doc.tournamentId)).length,
    matches: rows('matches').filter(doc => registered(doc.tournamentId)).length,
  };
  const skipped = Object.fromEntries(Object.entries(dump.collections)
    .map(([name, docs]) => [name, docs.length - (imported[name] ?? 0)]).filter(([, count]) => count));
  return { events, libraries, backups, peopleBackups, skipped };
}

/** Write into a new, empty database and prove that every record reads back identically. */
export async function importAtlas(sql: DatabaseSync, dump: AtlasDump) {
  const { events, libraries, backups, peopleBackups, skipped } = convertAtlas(dump);
  const db = sqliteDatabase(() => sql);
  for (const table of ['tournaments', 'song_libraries', 'tournament_backups', 'tournament_people_backups'])
    if (sql.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) throw new Error('Target database is not empty');
  for (const event of events) await db.createTournament(event.row, event.people);
  for (const library of libraries) await db.createSongLibrary(library);
  const insertBackup = sql.prepare('INSERT INTO tournament_backups (id, tournamentId, revision, body, people, createdAt, actor) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const b of backups) insertBackup.run(b.id, b.tournamentId, b.revision, b.body, b.people, b.createdAt, b.actor);
  const insertPeople = sql.prepare('INSERT INTO tournament_people_backups (id, tournamentId, revision, people, createdAt) VALUES (?, ?, ?, ?, ?)');
  for (const b of peopleBackups) insertPeople.run(b.id, b.tournamentId, b.revision, b.people, b.createdAt);

  const same = (actual: unknown, expected: unknown) => {
    if (!isDeepStrictEqual(actual, expected)) throw new Error('Imported data does not match the dump');
  };
  for (const { row, people } of events) {
    same({ ...await db.getTournament(row.id) }, row);
    same(await db.getTournamentPeople(row.id), people);
  }
  for (const library of libraries) same(await db.getSongLibrary(library.id), library);
  const all = (table: string) => sql.prepare(`SELECT * FROM ${table} ORDER BY id`).all().map(row => ({ ...row }));
  const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id < b.id ? -1 : 1);
  same(all('tournament_backups'), byId(backups));
  same(all('tournament_people_backups'), byId(peopleBackups));
  return {
    tournaments: events.map(({ row }) => {
      const state = JSON.parse(row.body);
      return { id: row.id, revision: row.revision, matches: state.matches.length,
        players: 'format' in state ? state.players.length : Object.values(state.rosters).flat().length };
    }),
    libraries: libraries.length, backups: backups.length, peopleBackups: peopleBackups.length, notImported: skipped,
  };
}
