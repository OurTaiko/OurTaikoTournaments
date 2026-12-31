import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';

const dir = await mkdtemp(tmpdir() + '/tournament-storage-');
const path = dir + '/nested/test.sqlite';
try {
  await build({ stdin: { contents: `
    export * from './lib/runtime';
    export * from './lib/sqlite';
    export { tournamentState } from './lib/tournament';
    export { makeTournament } from './lib/tournament-seed';
  `, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', outfile: dir + '/runtime.cjs' });
  // Every step runs in its own process: state must survive restarts and be shared between processes.
  const run = (code, env = {}) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', `import api from '${dir}/runtime.cjs';
      const db = api.runtime.DB;
      const row = (revision, updatedAt) => ({ id: 'test', revision, body: JSON.stringify({ ...api.tournamentState(api.makeTournament()), revision, updatedAt }) });
      const at = async () => JSON.parse((await db.getTournament('test')).body).updatedAt;
      ${code}`], { env: { ...process.env, DATABASE_PATH: path, ...env } });
    let out = '', err = '';
    child.stdout.on('data', data => out += data); child.stderr.on('data', data => err += data);
    child.on('close', status => status === 0 ? resolve(out.trim()) : reject(new Error(err)));
  });
  assert.equal(await run(`await db.createTournament(row(0,'first')); await db.createTournament(row(0,'overwrite')); console.log(await at())`), 'first');
  assert.equal(await run(`console.log(await db.updateTournament(row(1,'updated'),0), await db.updateTournament(row(1,'stale'),0), await at())`), 'true false updated');
  assert.equal(await run(`console.log(await at())`), 'updated');
  // Two servers (e.g. overlapping containers) race on one revision: exactly one commit wins.
  const race = await Promise.all(['a', 'b', 'c'].map(name => run(`console.log(await db.updateTournament(row(2,'${name}'),1))`)));
  assert.deepEqual(race.sort(), ['false', 'false', 'true']);
  await assert.rejects(run(`await db.updateTournament(row(9,'skip'),2)`), /increase by one/);
  await assert.rejects(run(`await db.updateTournament({id:'test',revision:3,body:'{}'},2)`), /Invalid tournament storage structure/);

  assert.equal(await run(`const input={organizers:['host'],admins:['helper']};
    console.log(await db.updateTournamentPeople('test',input,1), await db.updateTournamentPeople('test',input,2), await db.updateTournamentPeople('test',input,3),
      (await db.getTournament('test')).revision, JSON.parse((await db.getTournament('test')).body).revision, JSON.stringify(await db.getTournamentPeople('test')))`),
    'false true true 3 3 {"organizers":["host"],"admins":["helper"]}', 'Stale revision rejected, changed list bumps the revision once, identical list is a no-op');
  assert.equal(await run(`console.log(await db.updateTournamentWithBackup(row(4,'reset'),3,{id:'b',createdAt:'now',actor:'tester'}), await at())`), 'true reset');

  assert.equal(await run(`const t=Date.now(); await db.saveSession({id:'s',body:'session',expires:t+60000});
    console.log(!!await db.getSession('s',t+59999), await db.getSession('s',t+60000), await db.deleteSession('s'), await db.deleteSession('s'))`), 'true null true false');
  await run(`await db.saveSession({id:'expired',body:'x',expires:1}); await db.saveSession({id:'live',body:'x',expires:Date.now()+60000})`);

  const sql = new DatabaseSync(path);
  assert.deepEqual(sql.prepare('SELECT id FROM sessions').all().map(r => r.id), ['live'], 'New logins purge expired sessions');
  assert.equal(sql.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM tournament_people_backups').get().n, 1);
  const backup = sql.prepare('SELECT * FROM tournament_backups').get();
  assert.equal(backup.revision, 3); assert.equal(JSON.parse(backup.body).revision, 3);
  assert.deepEqual(JSON.parse(backup.people), { organizers: ['host'], admins: ['helper'] });
  sql.exec('PRAGMA user_version = 999'); sql.close();
  await assert.rejects(run(`await db.ping()`), /newer than this build/, 'An older image must not write to a newer database');
  await assert.rejects(run(`await db.ping()`, { NODE_ENV: 'production', DATABASE_PATH: 'relative.sqlite' }), /absolute path/);

  // A database created before schema versioning is adopted without losing rows.
  const old = new DatabaseSync(dir + '/old.sqlite');
  old.exec(`CREATE TABLE tournaments (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL); INSERT INTO tournaments VALUES ('demo', 5, '{}');`);
  old.close();
  assert.equal(await run(`console.log((await db.getTournament('demo')).revision, JSON.stringify(await db.getTournamentPeople('demo')))`, { DATABASE_PATH: dir + '/old.sqlite' }),
    '5 {"organizers":[],"admins":[]}');

  // The live database is at version 1: upgrading adds the registration tables and keeps everything else.
  const v1 = new DatabaseSync(dir + '/old.sqlite');
  v1.exec('DROP TABLE registrations; DROP TABLE registration_settings; PRAGMA user_version = 1');
  v1.close();
  assert.equal(await run(`const entry = version => ({ tournamentId:'demo', userId:'u', version, body: version, createdAt: version, updatedAt: version });
    console.log((await db.getTournament('demo')).revision, await db.saveRegistration(entry('a'), null), await db.saveRegistration(entry('b'), null),
      await db.saveRegistration(entry('b'), 'a'), await db.deleteRegistration('demo','u','a'), JSON.stringify(await db.listRegistrations('demo')))`, { DATABASE_PATH: dir + '/old.sqlite' }),
    '5 true false true false [{"tournamentId":"demo","userId":"u","version":"b","body":"b","createdAt":"a","updatedAt":"b"}]');
  const upgraded = new DatabaseSync(dir + '/old.sqlite');
  assert.equal(upgraded.prepare('PRAGMA user_version').get().user_version, 2);
  upgraded.close();
  console.log('PASS SQLite restart persistence, schema versioning, cross-process revision CAS, validation, atomic backups, people updates and session expiry.');
} finally { await rm(dir, { recursive: true, force: true }); }
