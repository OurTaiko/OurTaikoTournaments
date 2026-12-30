// Step 2 of leaving Atlas: build a new SQLite file from the dump. Works offline and never
// touches an existing file, so it can be repeated until the result is right.
// Usage: npm run atlas:import -- <dump.ejson> <new database.sqlite>
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { BSON } from 'mongodb';
import { openDatabase } from '../../lib/sqlite';
import { importAtlas, type AtlasDump } from './convert';

function readDump(source: string) {
  const text = readFileSync(source, 'utf8');
  // Parser errors quote the input, which holds private libraries.
  try { return BSON.EJSON.parse(text) as AtlasDump; } catch { throw new Error('Dump is not valid EJSON'); }
}

async function main([source, destination]: string[]) {
  if (!source || !destination) throw new Error('Usage: npm run atlas:import -- <dump.ejson> <new database.sqlite>');
  if (existsSync(destination)) throw new Error('Destination already exists; refusing to overwrite');
  process.umask(0o077);
  const partial = `${destination}.partial`;
  for (const suffix of ['', '-wal', '-shm']) rmSync(partial + suffix, { force: true });
  const sql = openDatabase(partial);
  try {
    const report = await importAtlas(sql, readDump(source));
    // Fold the write-ahead log in, so the single file is the whole database.
    sql.exec('PRAGMA journal_mode = DELETE');
    sql.close();
    renameSync(partial, destination);
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    if (sql.isOpen) sql.close();
    for (const suffix of ['', '-wal', '-shm']) rmSync(partial + suffix, { force: true });
    throw error;
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error('Import failed:', error instanceof Error ? error.message : 'Unknown');
  process.exitCode = 1;
});
