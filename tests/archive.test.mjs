import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

// Static archives must hold only what the public API already published.
const archive = JSON.parse(readFileSync('data/archive/hachicats-20260927.json', 'utf8'));
const { tournament, catalog, pools } = archive;
assert.equal(archive.id, 'hachicats-20260927');
assert.equal(tournament.matches.length, 48);
const played = new Set();
for (const m of tournament.matches) {
  assert.ok(m.published && ['complete', 'bye'].includes(m.status), `${m.id} is not a published final result`);
  assert.ok(m.winner && (m.winner === m.a?.id || m.winner === m.b?.id), `${m.id} winner is not a participant`);
  for (const s of m.scores) { assert.ok(catalog[s.songId], `${m.id} references unknown song ${s.songId}`); played.add(s.songId); }
  for (const id of [...m.picks.flat(), ...m.bans.filter(Boolean)]) assert.ok(catalog[id], `${m.id} references unknown pick ${id}`);
}
for (const id of Object.keys(catalog).filter(id => id.startsWith('special:')))
  assert.ok(played.has(id), `designated song ${id} was never played publicly`);
for (const [group, ids] of Object.entries(pools)) {
  assert.equal(ids.length, 12, `${group} pool size`);
  for (const id of ids) assert.ok(catalog[id]?.title, `${id} lacks a title`);
}
console.log('PASS HachiCats archive holds only published final results and designated songs that were played.');

assert.deepEqual(archive.organizerNames, ['涵涵', '鵺']);
const page = readFileSync('app/hachicats/20260927/page.tsx', 'utf8');
assert(page.includes('archive.organizerNames.join'));
assert(!page.includes('<TournamentOrganizers'), 'Archive must not mount the live SSO lookup component');
console.log('PASS archived organizer names are static nicknames, without SSO/account dependency.');

// Second CenturyLink: every result must follow from the ranking and the bracket definition.
const bundled = await build({
  stdin: { contents: `export * from './lib/centurylink'; export { tournaments } from './lib/tournaments';`, resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const cl = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
const corrections = JSON.parse(readFileSync('data/archive-corrections.json', 'utf8'));
const clArchive = JSON.parse(readFileSync('data/archive/centurylink-20261227.json', 'utf8'));
{
  const { tournament: event, catalog: songs, pools: stages } = clArchive;
  assert.equal(clArchive.id, 'centurylink-20261227');
  assert.equal(event.format, 'centurylink');
  assert.equal(event.players.length, 8);
  assert.equal(event.ranking.status, 'complete');
  assert.deepEqual(event.ranking.seeds, [...event.players].sort((a, b) => b.rankingScore - a.rankingScore).map(p => p.id));
  assert.deepEqual(event.matches.map(m => m.id), cl.clBracket.map(slot => slot.id));
  const match = id => event.matches.find(m => m.id === id);
  const loser = id => match(id).winner === match(id).a ? match(id).b : match(id).a;
  const resolve = source => 'seed' in source ? event.ranking.seeds[source.seed - 1] : 'winner' in source ? match(source.winner).winner : loser(source.loser);
  for (const m of event.matches) {
    const slot = cl.clDefinition(m.id);
    assert.ok(m.published && m.status === 'complete', `${m.id} is not a published final result`);
    assert.deepEqual([m.a, m.b], [resolve(slot.a), resolve(slot.b)], `${m.id} participants`);
    assert.ok(m.scores.length && m.scores.every(s => Number.isInteger(s.a) && Number.isInteger(s.b)), `${m.id} has missing scores`);
    const [a, b] = slot.kind === 'points' ? cl.clPoints(m) : cl.clTotals(m);
    assert.notEqual(a, b, `${m.id} is tied`);
    assert.equal(m.winner, a > b ? m.a : m.b, `${m.id} winner`);
    for (const id of [...m.scores.map(s => s.songId), ...m.picks.flat(), ...m.bans.flat()]) assert.ok(songs[id]?.title, `${m.id} references unknown song ${id}`);
  }
  assert.equal(new Set(cl.clStandings(event).map(row => row.playerId)).size, 8, 'Every player has exactly one final place');
  assert.deepEqual(stages, Object.fromEntries(Object.entries(cl.clPools)));
  // The organiser made all 32 pool songs and 6 designated songs public before the event.
  assert.deepEqual(Object.keys(songs).sort(), [...new Set(Object.values(cl.clPools).flat()), ...cl.clDesignatedKeys.map(cl.clSpecialId)].sort());
  assert.ok(Object.values(songs).every(song => song.title && song.stars));
  assert.deepEqual(clArchive.organizerNames, ['社畜']);
  // Post-event song corrections are recorded with the snapshot and change nothing but the song.
  assert.deepEqual(clArchive.corrections, corrections['centurylink-20261227']);
  assert.ok(clArchive.corrections.every(c => c.note.trim()), 'Corrections are explained publicly');
  assert.deepEqual(match('G10').picks, [['cl-18'], ['cl-7']]);
  assert.deepEqual(match('G10').scores[0], { songId: 'cl-18', a: 953000, b: 990810 });
}
for (const event of cl.tournaments.filter(event => event.archived)) {
  assert.equal(JSON.parse(readFileSync(`data/archive/${event.id}.json`, 'utf8')).id, event.id);
  const source = readFileSync(`app${event.href}/page.tsx`, 'utf8');
  assert(source.includes(`@/data/archive/${event.id}.json`), `${event.id} page must render its archive`);
  assert.doesNotMatch(source, /fetch\(|setInterval|useSSO|useTournamentAccess|useSongCatalog|<TournamentOrganizers/, `${event.id} page must stay static`);
}
console.log('PASS CenturyLink archive replays from ranking to final places; archived pages render only their snapshot.');

// Exercise the real writer in a temporary directory with public API fixtures.
const dir = await mkdtemp(tmpdir() + '/tournament-archive-');
const originalFetch = globalThis.fetch, originalArgv = process.argv;
try {
  await mkdir(dir + '/scripts');
  await mkdir(dir + '/data/archive', { recursive: true });
  await copyFile('scripts/archive-tournament.mjs', dir + '/scripts/archive-tournament.mjs');
  await copyFile('data/archive-corrections.json', dir + '/data/archive-corrections.json');
  process.argv = [process.execPath, dir + '/scripts/archive-tournament.mjs', 'https://archive.example', 'hachicats', '20260927'];
  let validNames = true;
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/songs')) return Response.json({ catalog, pools, stale: false, incomplete: false });
    if (path.endsWith('/organizers')) return Response.json({ organizerNames: validNames ? archive.organizerNames : [null] });
    assert.equal(path, '/api/tournaments/hachicats/20260927');
    return Response.json({ tournament, demo: false });
  };
  const script = pathToFileURL(dir + '/scripts/archive-tournament.mjs').href;
  await import(script);
  assert.deepEqual(await readdir(dir + '/data/archive'), ['hachicats-20260927.json']);
  const file = dir + '/data/archive/hachicats-20260927.json';
  const contents = await readFile(file, 'utf8');
  const generated = JSON.parse(contents);
  assert.deepEqual(generated.organizerNames, ['涵涵', '鵺']);
  assert.deepEqual(generated.tournament, tournament);
  assert.deepEqual(generated.catalog, catalog);
  assert.deepEqual(generated.pools, pools);
  assert.ok(!('corrections' in generated));
  validNames = false;
  await assert.rejects(import(script + '?invalid-nicknames'), /Organizer nicknames are unavailable/);
  assert.equal(await readFile(file, 'utf8'), contents, 'Failed nickname lookup must not overwrite the archive');
  console.log('PASS archive writer combines nicknames and unchanged results in one file; invalid nicknames preserve the existing archive.');

  // Replaying corrections on the originally published songs must reproduce the committed archive.
  const published = structuredClone(clArchive.tournament);
  for (const { matchId, from, to } of clArchive.corrections) {
    const m = published.matches.find(m => m.id === matchId);
    m.scores.find(s => s.songId === to).songId = from;
    m.picks = m.picks.map(side => side.map(id => id === to ? from : id));
  }
  let source = published;
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/songs')) return Response.json({ catalog: clArchive.catalog, pools: clArchive.pools, stale: false, incomplete: false });
    if (path.endsWith('/organizers')) return Response.json({ organizerNames: clArchive.organizerNames });
    return Response.json({ tournament: source, demo: false });
  };
  process.argv = [process.execPath, dir + '/scripts/archive-tournament.mjs', 'https://archive.example', 'centurylink', '20261227'];
  await import(script + '?corrections');
  const corrected = await readFile(dir + '/data/archive/centurylink-20261227.json', 'utf8');
  assert.deepEqual(JSON.parse(corrected).tournament, clArchive.tournament);
  assert.deepEqual(JSON.parse(corrected).corrections, clArchive.corrections);
  source = clArchive.tournament;
  await assert.rejects(import(script + '?stale-correction'), /does not match the published result/);
  assert.equal(await readFile(dir + '/data/archive/centurylink-20261227.json', 'utf8'), corrected);
  console.log('PASS archive writer replays recorded song corrections and rejects ones that no longer apply.');
} finally {
  globalThis.fetch = originalFetch;
  process.argv = originalArgv;
  await rm(dir, { recursive: true, force: true });
}
