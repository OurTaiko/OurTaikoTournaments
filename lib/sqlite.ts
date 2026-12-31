import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import type { Database, RegistrationRow, RegistrationSettingsRow, SessionRow, TournamentRow } from './database';
import { parseTournamentPeople, type TournamentPeople } from './tournament-people';
import { validateStoredTournament } from './tournament-schema';

/**
 * Append-only schema history: entry N upgrades user_version N to N + 1. Never edit a released
 * entry; add a new one. The first entry also adopts databases created before versioning.
 */
const migrations: ((sql: DatabaseSync) => void)[] = [
  sql => {
    sql.exec(`
      CREATE TABLE IF NOT EXISTS tournaments (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS song_libraries (id TEXT PRIMARY KEY NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY NOT NULL, body TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires);
      CREATE TABLE IF NOT EXISTS tournament_backups (
        id TEXT PRIMARY KEY NOT NULL, tournamentId TEXT NOT NULL, revision INTEGER NOT NULL,
        body TEXT NOT NULL, createdAt TEXT NOT NULL, actor TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS tournament_backups_event ON tournament_backups(tournamentId, createdAt);
      CREATE TABLE IF NOT EXISTS tournament_people_backups (
        id TEXT PRIMARY KEY NOT NULL, tournamentId TEXT NOT NULL, revision INTEGER NOT NULL,
        people TEXT, createdAt TEXT NOT NULL);`);
    for (const table of ['tournaments', 'tournament_backups'])
      if (!sql.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = 'people'`).get())
        sql.exec(`ALTER TABLE ${table} ADD COLUMN people TEXT`);
  },
  sql => {
    sql.exec(`
      CREATE TABLE registration_settings (tournamentId TEXT PRIMARY KEY NOT NULL, version TEXT NOT NULL, body TEXT NOT NULL);
      CREATE TABLE registrations (
        tournamentId TEXT NOT NULL, userId TEXT NOT NULL, version TEXT NOT NULL, body TEXT NOT NULL,
        createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, PRIMARY KEY (tournamentId, userId));`);
  },
];
export const schemaVersion = migrations.length;

/** Everything inside runs synchronously, so no other request can interleave on this connection. */
function transaction<T>(sql: DatabaseSync, action: () => T): T {
  sql.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    sql.exec('COMMIT');
    return result;
  } catch (error) {
    // Some errors (e.g. a full disk) already rolled back; keep the original cause.
    try { sql.exec('ROLLBACK'); } catch { /* no open transaction */ }
    throw error;
  }
}

export function openDatabase(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const sql = new DatabaseSync(path);
  try {
    // Wait for another process (maintenance CLI, a restarting container) instead of failing.
    sql.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    transaction(sql, () => {
      const { user_version: current } = sql.prepare('PRAGMA user_version').get() as { user_version: number };
      if (current > schemaVersion) throw new Error(`Database schema ${current} is newer than this build (${schemaVersion})`);
      for (let version = current; version < schemaVersion; version++) migrations[version](sql);
      if (current < schemaVersion) sql.exec(`PRAGMA user_version = ${schemaVersion}`);
    });
    return sql;
  } catch (error) {
    sql.close();
    throw error;
  }
}

const decodePeople = (people: string | null) =>
  parseTournamentPeople(people ? JSON.parse(people) : { organizers: [], admins: [] });

/** The connection is resolved per call, so importing this module never opens a file. */
export function sqliteDatabase(connect: () => DatabaseSync): Database {
  const get = <T>(sql: string, ...values: (string | number | null)[]) =>
    (connect().prepare(sql).get(...values) as T | undefined) ?? null;
  const run = (sql: string, ...values: (string | number | null)[]) =>
    Number(connect().prepare(sql).run(...values).changes);
  // Malformed references must fail before they are stored, not when spectators read them.
  const validate = (row: TournamentRow) => validateStoredTournament(JSON.parse(row.body), row.revision);
  const replace = (row: TournamentRow, previous: number) => {
    if (!Number.isSafeInteger(previous) || previous < 0 || row.revision !== previous + 1)
      throw new Error('Tournament revisions must increase by one');
    validate(row);
    return run('UPDATE tournaments SET body = ?, revision = ? WHERE id = ? AND revision = ?', row.body, row.revision, row.id, previous) === 1;
  };
  return {
    async ping() { get('SELECT COUNT(*) FROM tournaments'); },
    async getSongLibrary(id) {
      const row = get<{ body: string }>('SELECT body FROM song_libraries WHERE id = ?', id);
      return row ? JSON.parse(row.body) : null;
    },
    async createSongLibrary(library) {
      run('INSERT OR IGNORE INTO song_libraries (id, body) VALUES (?, ?)', library.id, JSON.stringify(library));
    },
    async getTournament(id) { return get<TournamentRow>('SELECT id, revision, body FROM tournaments WHERE id = ?', id); },
    async getTournamentPeople(id) {
      const row = get<{ people: string | null }>('SELECT people FROM tournaments WHERE id = ?', id);
      return row && decodePeople(row.people);
    },
    async createTournament(row, people) {
      validate(row);
      run('INSERT OR IGNORE INTO tournaments (id, revision, body, people) VALUES (?, ?, ?, ?)',
        row.id, row.revision, row.body, people ? JSON.stringify(parseTournamentPeople(people)) : null);
    },
    async updateTournament(row, previous) { return replace(row, previous); },
    async updateTournamentWithBackup(row, previous, backup) {
      return transaction(connect(), () => {
        const saved = run(`INSERT INTO tournament_backups (id, tournamentId, revision, body, people, createdAt, actor)
          SELECT ?, id, revision, body, people, ?, ? FROM tournaments WHERE id = ? AND revision = ?`,
          backup.id, backup.createdAt, backup.actor, row.id, previous);
        return saved === 1 && replace(row, previous);
      });
    },
    async updateTournamentPeople(id, input, previous) {
      const people: TournamentPeople = parseTournamentPeople(input);
      return transaction(connect(), () => {
        const current = get<TournamentRow & { people: string | null }>('SELECT id, revision, body, people FROM tournaments WHERE id = ?', id);
        if (!current || current.revision !== previous) return false;
        if (isDeepStrictEqual(decodePeople(current.people), people)) return true;
        const now = new Date().toISOString();
        run('INSERT INTO tournament_people_backups (id, tournamentId, revision, people, createdAt) VALUES (?, ?, ?, ?, ?)',
          randomUUID(), id, previous, current.people, now);
        run('UPDATE tournaments SET people = ? WHERE id = ?', JSON.stringify(people), id);
        const state = { ...JSON.parse(current.body), revision: previous + 1, updatedAt: now };
        return replace({ id, revision: previous + 1, body: JSON.stringify(state) }, previous);
      });
    },
    async getRegistrationSettings(tournamentId) {
      return get<RegistrationSettingsRow>('SELECT tournamentId, version, body FROM registration_settings WHERE tournamentId = ?', tournamentId);
    },
    async saveRegistrationSettings(row, previous) {
      return (previous === null
        ? run('INSERT OR IGNORE INTO registration_settings (tournamentId, version, body) VALUES (?, ?, ?)', row.tournamentId, row.version, row.body)
        : run('UPDATE registration_settings SET version = ?, body = ? WHERE tournamentId = ? AND version = ?', row.version, row.body, row.tournamentId, previous)) === 1;
    },
    async listRegistrations(tournamentId) {
      return connect().prepare('SELECT * FROM registrations WHERE tournamentId = ? ORDER BY createdAt, userId').all(tournamentId) as RegistrationRow[];
    },
    async getRegistration(tournamentId, userId) {
      return get<RegistrationRow>('SELECT * FROM registrations WHERE tournamentId = ? AND userId = ?', tournamentId, userId);
    },
    async saveRegistration(row, previous) {
      return (previous === null
        ? run('INSERT OR IGNORE INTO registrations (tournamentId, userId, version, body, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
          row.tournamentId, row.userId, row.version, row.body, row.createdAt, row.updatedAt)
        : run('UPDATE registrations SET version = ?, body = ?, updatedAt = ? WHERE tournamentId = ? AND userId = ? AND version = ?',
          row.version, row.body, row.updatedAt, row.tournamentId, row.userId, previous)) === 1;
    },
    async deleteRegistration(tournamentId, userId, previous) {
      return run('DELETE FROM registrations WHERE tournamentId = ? AND userId = ? AND version = ?', tournamentId, userId, previous) === 1;
    },
    async saveSession(row) {
      // A long-running server has no TTL index: drop expired sessions as new ones arrive.
      run('DELETE FROM sessions WHERE expires <= ?', Date.now());
      run('INSERT INTO sessions (id, body, expires) VALUES (?, ?, ?)', row.id, row.body, row.expires);
    },
    async getSession(id, now) { return get<SessionRow>('SELECT id, body, expires FROM sessions WHERE id = ? AND expires > ?', id, now); },
    async updateSession(id, previousBody, body, now) {
      return run('UPDATE sessions SET body = ? WHERE id = ? AND body = ? AND expires > ?', body, id, previousBody, now) > 0;
    },
    async deleteSession(id, previousBody) {
      return (previousBody === undefined
        ? run('DELETE FROM sessions WHERE id = ?', id)
        : run('DELETE FROM sessions WHERE id = ? AND body = ?', id, previousBody)) > 0;
    },
  };
}
