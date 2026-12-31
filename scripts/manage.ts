// Database maintenance for the SQLite deployment. Bundled into the image as manage.mjs.
//   Server: docker compose exec app node manage.mjs <command>
//   Local:  DATABASE_PATH=... npm run manage -- <command>
// Private input is read from a file or stdin (-) and never printed.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeCenturyLink } from '../lib/centurylink';
import { parseCenturyLinkSongLibrary } from '../lib/centurylink-song-library';
import { databasePath } from '../lib/runtime';
import { makeRegistrationOnly } from '../lib/registration-only';
import { parseSongLibrary } from '../lib/song-library';
import { openDatabase, sqliteDatabase } from '../lib/sqlite';
import { tournamentState } from '../lib/tournament';
import { parseTournamentPeople } from '../lib/tournament-people';
import { isCenturyLinkScope, isRegistrationOnly, resolveTournamentScope } from '../lib/tournament-scope';
import { makeTournament } from '../lib/tournament-seed';
import { tournaments } from '../lib/tournaments';

const usage = `Usage: manage <command>
  status                                       Events, revisions and library presence
  init <event-id>                              Create a registered event; never overwrites
  library <event-id> <file|->                  Import the private song library; never overwrites
  people <event-id> <file|-> [--apply --revision N]
                                               Set organizers/admins of a live event (default: dry run)
  backup [--keep N]                            Consistent copy in <database dir>/backups, without login sessions`;

class UsageError extends Error {}
const demand = (ok: unknown, message = usage) => { if (!ok) throw new UsageError(message); };
const readJson = (file: string): unknown => {
  const text = readFileSync(file === '-' ? 0 : file, 'utf8');
  // JSON.parse errors quote the input; private files must not reach the terminal or logs.
  try { return JSON.parse(text); } catch { throw new UsageError('Input is not valid JSON'); }
};

async function main([command, ...args]: string[]) {
  const commands = ['status', 'init', 'library', 'people', 'backup'];
  demand(commands.includes(command));
  process.umask(0o077);
  const path = databasePath();
  const sql = openDatabase(path);
  const db = sqliteDatabase(() => sql);
  // Only events registered in code can be addressed; demo records are never touched here.
  const event = (id?: string) => {
    demand(id && tournaments.some(entry => entry.id === id), `Unknown event. Registered: ${tournaments.map(entry => entry.id).join(', ')}`);
    return { id: id!, scope: resolveTournamentScope(id!, false) };
  };
  try {
    if (command === 'status') {
      demand(args.length === 0);
      for (const { id, archived } of tournaments) {
        const row = await db.getTournament(id);
        const people = await db.getTournamentPeople(id);
        console.log(`${id}: ${archived ? 'archived' : 'live'}, ${row ? `revision ${row.revision}, ${JSON.parse(row.body).matches.length} matches` : 'NOT PROVISIONED'}, ` +
          `library ${await db.getSongLibrary(id) ? 'present' : 'MISSING'}, ${people?.organizers.length ?? 0} organizers, ${people?.admins.length ?? 0} admins`);
      }
    }
    if (command === 'init') {
      demand(args.length === 1);
      const { id, scope } = event(args[0]);
      const existed = !!await db.getTournament(id);
      const initial = isRegistrationOnly(id) ? makeRegistrationOnly() : isCenturyLinkScope(scope) ? makeCenturyLink() : tournamentState(makeTournament());
      await db.createTournament({ id, revision: 0, body: JSON.stringify(initial) });
      console.log(`${id}: ${existed ? 'already exists, left unchanged' : 'created'} at revision ${(await db.getTournament(id))!.revision}.`);
    }
    if (command === 'library') {
      demand(args.length === 2);
      const { id, scope } = event(args[0]);
      demand(!isRegistrationOnly(id), 'This event has no format yet, so it cannot have a song library');
      const library = (isCenturyLinkScope(scope) ? parseCenturyLinkSongLibrary : parseSongLibrary)(readJson(args[1]));
      demand(library.id === id, 'The library file belongs to another event');
      await db.createSongLibrary(library);
      demand(JSON.stringify(await db.getSongLibrary(id)) === JSON.stringify(library), 'A different library already exists; refusing to overwrite');
      console.log(`${id}: song library verified.`);
    }
    if (command === 'people') {
      const [target, file, ...flags] = args;
      demand(file && (flags.length === 0 || (flags.length === 3 && flags[0] === '--apply' && flags[1] === '--revision' && /^\d+$/.test(flags[2]))));
      const { id } = event(target);
      demand(!tournaments.find(entry => entry.id === id)!.archived, 'Archived events use the static organizer names in data/archive');
      const people = parseTournamentPeople(readJson(file));
      const row = await db.getTournament(id);
      demand(row, 'Tournament has not been provisioned');
      const summary = `${people.organizers.length} organizers, ${people.admins.length} admins`;
      if (!flags.length) console.log(`Dry run, nothing written. ${id} is at revision ${row!.revision}; would set ${summary}.`);
      else {
        demand(await db.updateTournamentPeople(id, people, Number(flags[2])), `Revision changed (now ${row!.revision}); nothing written`);
        console.log(`${id}: ${summary}; revision ${(await db.getTournament(id))!.revision}.`);
      }
    }
    if (command === 'backup') {
      demand(args.length === 0 || (args.length === 2 && args[0] === '--keep' && /^[1-9]\d*$/.test(args[1])));
      const directory = join(dirname(path), 'backups');
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const name = `tournaments-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
      const partial = join(directory, `.${name}.partial`);
      try {
        sql.prepare('VACUUM INTO ?').run(partial);
        const copy = new DatabaseSync(partial);
        try {
          // Access tokens have no place in off-site copies; users simply log in again after a restore.
          copy.exec('PRAGMA secure_delete = ON; DELETE FROM sessions;');
          const { integrity_check: result } = copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
          if (result !== 'ok') throw new Error('Backup failed its integrity check');
        } finally { copy.close(); }
        renameSync(partial, join(directory, name));
      } finally { rmSync(partial, { force: true }); }
      console.log(join(directory, name));
      if (args.length) {
        const old = readdirSync(directory).filter(file => /^tournaments-[\dTZ-]+\.sqlite$/.test(file)).sort().slice(0, -Number(args[1]));
        for (const file of old) rmSync(join(directory, file));
        if (old.length) console.log(`Removed ${old.length} older backup(s).`);
      }
    }
  } finally { sql.close(); }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof Error ? error.message : 'Maintenance failed');
  process.exitCode = 1;
});
