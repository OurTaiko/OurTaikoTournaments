import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';

const dir = await mkdtemp(tmpdir() + '/tournament-manage-');
const path = dir + '/db/test.sqlite';
try {
  await build({ entryPoints: ['scripts/manage.ts'], bundle: true, platform: 'node', format: 'esm', outfile: dir + '/manage.mjs' });
  await build({ entryPoints: ['lib/demo-song-library.ts'], bundle: true, platform: 'node', format: 'esm', outfile: dir + '/library.mjs' });
  await build({ stdin: { contents: `export * from './lib/tournaments'; export * from './lib/tournament-scope'`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', outfile: dir + '/events.mjs' });
  const { demoSongLibrary } = await import(dir + '/library.mjs');
  const { isRegistrationOnly, tournaments } = await import(dir + '/events.mjs');
  const manage = (args, input) => {
    const p = spawnSync(process.execPath, [dir + '/manage.mjs', ...args], { env: { ...process.env, DATABASE_PATH: path }, encoding: 'utf8', input });
    return { ok: p.status === 0, text: p.stdout + p.stderr };
  };
  const id = 'hachicats-20260927';
  for (const args of [[], ['reset', id], ['init'], ['init', 'demo'], ['init', 'unknown'], ['backup', '--keep', '0'], ['people', id, '-', '--apply']])
    assert.equal(manage(args, '{}').ok, false, args.join(' '));
  assert.match(manage(['status']).text, /NOT PROVISIONED, library MISSING/);
  assert.match(manage(['init', id]).text, /created at revision 0/);
  assert.match(manage(['init', id]).text, /already exists/);
  assert.match(manage(['init', 'centurylink-20261227']).text, /created/);

  const library = demoSongLibrary(id);
  library.designated.siamese.final.songID = 987654;
  const file = dir + '/library.json'; await writeFile(file, JSON.stringify(library));
  assert.equal(manage(['library', 'centurylink-20261227', file]).ok, false);
  assert.equal(manage(['library', id, file]).ok, true);
  assert.equal(manage(['library', id, '-'], JSON.stringify(library)).ok, true, 'Re-running with the same file only verifies');
  library.designated.siamese.final.songID = 987655;
  const conflict = manage(['library', id, '-'], JSON.stringify(library));
  assert.equal(conflict.ok, false); assert.match(conflict.text, /refusing to overwrite/);
  const invalid = manage(['library', id, '-'], '987656 not json');
  assert.equal(invalid.ok, false);
  for (const { text } of [conflict, invalid, manage(['status'])]) assert(!/98765\d/.test(text), 'Private songs must never be printed');
  const people = manage(['people', id, '-'], '{"organizers":["private-host"],"admins":[]}');
  assert.equal(people.ok, false, 'Archived events keep static organizer names'); assert(!people.text.includes('private-host'));

  // An event that only takes sign-ups gets organizers, but no song library.
  const next = tournaments.find(event => isRegistrationOnly(event.id)).id;
  assert.match(manage(['init', next]).text, /created at revision 0/);
  assert.equal(manage(['library', next, file]).ok, false);
  const hosts = '{"organizers":["private-host"],"admins":[]}';
  assert.match(manage(['people', next, '-'], hosts).text, /Dry run/);
  const saved = manage(['people', next, '-', '--apply', '--revision', '0'], hosts);
  assert.equal(saved.ok, true, saved.text); assert(!saved.text.includes('private-host'));
  assert.match(manage(['status']).text, new RegExp(`${next}: live, revision 1, 0 matches, library MISSING, 1 organizers`));

  const sql = new DatabaseSync(path);
  sql.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('session', 'PRIVATE-TOKEN', Date.now() + 60000);
  for (let i = 0; i < 3; i++) assert.equal(manage(['backup', '--keep', '2']).ok, true);
  const files = await readdir(dir + '/db/backups');
  assert.equal(files.length, 2, 'Old backups are pruned and no partial file remains');
  const backup = dir + '/db/backups/' + files[0];
  assert.equal((await stat(backup)).mode & 0o777, 0o600);
  const copy = new DatabaseSync(backup, { readOnly: true });
  for (const table of ['tournaments', 'song_libraries'])
    assert.deepEqual(copy.prepare(`SELECT * FROM ${table} ORDER BY id`).all(), sql.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
  assert.equal(copy.prepare('PRAGMA user_version').get().user_version, sql.prepare('PRAGMA user_version').get().user_version);
  assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 1, 'Backing up must not log anyone out');
  copy.close(); sql.close();
  console.log('PASS maintenance CLI provisioning, non-overwriting library import, private output, archived-event guard and pruned session-free backups.');
} finally { await rm(dir, { recursive: true, force: true }); }
