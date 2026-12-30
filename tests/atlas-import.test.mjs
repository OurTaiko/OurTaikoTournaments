import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { BSON } from 'mongodb';

const dir = await mkdtemp(process.cwd() + '/node_modules/.atlas-import-');
try {
  await build({ stdin: { contents: `
    export * from './scripts/atlas/documents'; export * from './scripts/atlas/convert';
    export * from './lib/tournament-seed'; export * from './lib/tournament'; export * from './lib/centurylink';
    export * from './lib/demo-song-library'; export * from './lib/centurylink-song-library';
  `, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', outfile: dir + '/test.cjs' });
  await build({ entryPoints: ['scripts/atlas/import.ts'], bundle: true, platform: 'node', format: 'esm', external: ['mongodb'], outfile: dir + '/import.mjs' });
  const api = (await import(dir + '/test.cjs')).default;
  const hachi = 'hachicats-20260927', century = 'centurylink-20261227';
  const state = api.tournamentState(api.makeTournament(true));
  state.revision = 168;
  state.matches[0].scores = [{ songId: 'synthetic-chart', a: 0, b: null }];
  state.matches.find(m => m.round === 3).scores = [{ songId: 'special:synthetic-legacy-id', a: 10, b: 20 }];
  const row = { id: hachi, revision: 168, body: JSON.stringify(state) };
  const parts = api.splitTournament(row);
  assert.equal(parts.matches.length, 48); assert.equal(parts.participants.length, 48);
  assert.deepEqual(JSON.parse(api.joinTournament(parts.tournament, parts.participants.toReversed(), parts.matches.toReversed()).body), state);
  assert.throws(() => api.joinTournament(parts.tournament, parts.participants.slice(1), parts.matches));
  const contaminated = structuredClone(parts.matches); contaminated[0].tournamentId = 'other';
  assert.throws(() => api.joinTournament(parts.tournament, parts.participants, contaminated));

  const clState = api.makeCenturyLink(['a', 'b', 'c'].map(id => ({ id, name: id, rankingScore: 5 }))); clState.revision = 225;
  const cl = api.splitTournament({ id: century, revision: 225, body: JSON.stringify(clState) });
  const other = api.splitTournament({ ...row, id: 'demo' });
  const document = ({ id, ...fields }) => ({ _id: id, ...fields });
  const dump = { format: 'atlas-dump-v1', database: 'tournaments', exportedAt: 'now', collections: {
    // Natural order is arbitrary, and both events live in the same collections.
    tournaments: [other.tournament, { ...cl.tournament, organizers: ['fei'], admins: [] }, parts.tournament],
    tournament_participants: [...cl.participants, ...parts.participants, ...other.participants].toReversed(),
    matches: [...parts.matches, ...other.matches, ...cl.matches].toReversed(),
    song_libraries: [api.demoCenturyLinkSongLibrary(century), api.demoSongLibrary(hachi)].map(document),
    tournament_backups: [
      { _id: 'z-legacy', tournamentId: hachi, revision: 11, body: '{ "exact": "bytes" }', createdAt: '2026-09-24T00:00:00.000Z', actor: 'migration' },
      { _id: 'a-native', tournamentId: century, revision: 3, schemaVersion: 3, snapshot: clState, organizers: ['fei'], admins: [], createdAt: new Date('2026-12-01T00:00:00Z'), actor: 'someone' },
    ],
    tournament_people_backups: [{ _id: 'p', tournamentId: century, revision: 64, createdAt: '2026-10-10T00:00:00.000Z', snapshot: { _id: century, revision: 64 } }],
    admins: [{ _id: 'old-admin' }],
  } };
  const write = async (name, value) => { await writeFile(dir + '/' + name, typeof value === 'string' ? value : BSON.EJSON.stringify(value, { relaxed: false })); return dir + '/' + name; };
  const run = (source, target) => spawnSync(process.execPath, [dir + '/import.mjs', source, target], { encoding: 'utf8' });
  const source = await write('dump.ejson', dump), target = dir + '/out.sqlite';
  const result = run(source, target);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    tournaments: [{ id: hachi, revision: 168, matches: 48, players: 48 }, { id: century, revision: 225, matches: 14, players: 3 }],
    libraries: 2, backups: 2, peopleBackups: 1,
    notImported: { tournaments: 1, tournament_participants: 48, matches: 48, admins: 1 },
  });
  assert.equal((await stat(target)).mode & 0o777, 0o600);
  await assert.rejects(stat(target + '-wal'), 'The result must be one self-contained file');
  const sql = new DatabaseSync(target, { readOnly: true });
  const event = id => sql.prepare('SELECT * FROM tournaments WHERE id = ?').get(id);
  assert.deepEqual(JSON.parse(event(hachi).body), state); assert.deepEqual(JSON.parse(event(century).body), clState);
  assert.equal(event(century).people, '{"organizers":["fei"],"admins":[]}'); assert.equal(event('demo'), undefined);
  assert.equal(sql.prepare("SELECT body FROM tournament_backups WHERE id = 'z-legacy'").get().body, '{ "exact": "bytes" }');
  assert.deepEqual(JSON.parse(sql.prepare("SELECT body FROM tournament_backups WHERE id = 'a-native'").get().body), clState);
  sql.close();
  assert.notEqual(run(source, target).status, 0, 'Existing files are never overwritten');

  // Incomplete or foreign data aborts without leaving a database behind.
  for (const mutate of [
    d => { d.collections.matches.pop(); }, d => { d.collections.tournaments.pop(); }, d => { d.collections.song_libraries.pop(); },
    d => { d.collections.tournaments[2].schemaVersion = 1; }, d => { d.format = 'other'; },
  ]) {
    const broken = structuredClone(dump); mutate(broken);
    const failed = run(await write('broken.ejson', broken), dir + '/broken.sqlite');
    assert.notEqual(failed.status, 0);
    for (const suffix of ['', '.partial', '.partial-wal']) await assert.rejects(stat(dir + '/broken.sqlite' + suffix));
  }
  assert(!run(await write('garbage.ejson', 'PRIVATE'), dir + '/broken.sqlite').stderr.includes('PRIVATE'));
  console.log('PASS Atlas dump converts losslessly to one SQLite file; incomplete dumps and existing targets fail closed.');
} finally { await rm(dir, { recursive: true, force: true }); }
