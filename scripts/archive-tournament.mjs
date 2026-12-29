// Freeze a finished tournament from its public API into a static archive.
// Only public responses are read, so unpublished picks or private libraries cannot leak.
// Song mix-ups confirmed after the event are listed in data/archive-corrections.json and replayed here.
// Usage: node scripts/archive-tournament.mjs <origin> <series> <edition>
import { readFileSync, writeFileSync } from 'node:fs';

const [origin, series, edition] = process.argv.slice(2);
if (!origin || !series || !edition) throw new Error('Usage: node scripts/archive-tournament.mjs <origin> <series> <edition>');
const base = new URL(`/api/tournaments/${series}/${edition}`, origin).href;
const get = async path => {
  const response = await fetch(base + path, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${base + path}: HTTP ${response.status}`);
  return response.json();
};
const [{ tournament, demo }, { catalog, pools, stale, incomplete }, { organizerNames }] = await Promise.all([get(''), get('/songs'), get('/organizers')]);
if (!Array.isArray(organizerNames) || !organizerNames.every(name => typeof name === 'string' && name.trim()))
  throw new Error('Organizer nicknames are unavailable; retry later');
if (demo) throw new Error('Refusing to archive demo data');
if (stale || incomplete) throw new Error('Song metadata is stale or incomplete; retry later');
const open = tournament.matches.filter(m => !m.published || !['complete', 'bye'].includes(m.status));
if (open.length) throw new Error(`Tournament is not finished: ${open.map(m => m.id).join(', ')}`);

const id = `${series}-${edition}`;
const corrections = JSON.parse(readFileSync(new URL('../data/archive-corrections.json', import.meta.url), 'utf8'))[id] ?? [];
for (const { matchId, from, to } of corrections) {
  const match = tournament.matches.find(m => m.id === matchId);
  const played = match?.scores.filter(s => s.songId === from) ?? [];
  // Fail closed: a correction already made in the database must be removed from the list.
  if (played.length !== 1 || !catalog[to] || match.scores.some(s => s.songId === to))
    throw new Error(`Correction ${matchId} ${from} -> ${to} does not match the published result`);
  played[0].songId = to;
  match.picks = match.picks.map(side => side.map(song => song === from ? to : song));
}
const file = new URL(`../data/archive/${id}.json`, import.meta.url);
writeFileSync(file, JSON.stringify({ id, archivedAt: new Date().toISOString(), source: base, organizerNames, ...(corrections.length && { corrections }), tournament, catalog, pools }, null, 2) + '\n');
console.log(`Archived ${id} at revision ${tournament.revision}: ${tournament.matches.length} matches, ${Object.keys(catalog).length} songs.`);
