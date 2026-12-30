// Step 1 of leaving Atlas: dump every collection except login sessions to a private EJSON file.
// Read-only on Atlas; a snapshot transaction keeps events, matches and participants consistent.
// Usage: node --env-file=<private env> scripts/atlas/export.mjs <new dump.ejson>
import { writeFileSync } from 'node:fs';
import { BSON, MongoClient } from 'mongodb';

const [destination] = process.argv.slice(2);
const { MONGODB_URI, MONGODB_DB } = process.env;
if (!destination || !MONGODB_URI || !MONGODB_DB)
  throw new Error('Usage: node --env-file=<private env with MONGODB_URI, MONGODB_DB> scripts/atlas/export.mjs <new dump.ejson>');
const client = new MongoClient(MONGODB_URI, { maxPoolSize: 2, serverSelectionTimeoutMS: 10_000 });
try {
  const db = client.db(MONGODB_DB);
  // Sessions hold access tokens and expire within days; users log in again after the move.
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(entry => entry.name)
    .filter(name => name !== 'sessions' && !name.startsWith('system.')).sort();
  const session = client.startSession();
  let collections;
  try {
    collections = await session.withTransaction(async () => {
      const result = {};
      for (const name of names) result[name] = await db.collection(name).find({}, { session }).toArray();
      return result;
    }, { readConcern: { level: 'snapshot' }, readPreference: 'primary' });
  } finally { await session.endSession(); }
  const dump = { format: 'atlas-dump-v1', database: db.databaseName, exportedAt: new Date().toISOString(), collections };
  writeFileSync(destination, BSON.EJSON.stringify(dump, { relaxed: false }), { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify(Object.fromEntries(names.map(name => [name, collections[name].length]))));
} catch (error) {
  // Driver errors may contain connection details; keep credentials out of logs.
  console.error('Export failed:', error?.name ?? 'Error', error?.code ?? '');
  process.exitCode = 1;
} finally { await client.close(); }
