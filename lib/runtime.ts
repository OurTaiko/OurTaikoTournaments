import { isAbsolute, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Database } from "./database";
import { openDatabase, sqliteDatabase } from "./sqlite";

export function databasePath() {
  const path = process.env.DATABASE_PATH || ".data/tournaments.sqlite";
  // The standalone server runs from .next, which the next build deletes.
  if (process.env.NODE_ENV === "production" && !isAbsolute(path))
    throw new Error("DATABASE_PATH must be an absolute path in production");
  return resolve(path);
}

// Next.js may evaluate this module once per route bundle; share one connection per process.
const shared = globalThis as typeof globalThis & { tournamentConnection?: DatabaseSync };
const database = sqliteDatabase(() => shared.tournamentConnection ??= openDatabase(databasePath()));

export const runtime = new Proxy({} as Record<string, string> & { DB: Database }, {
  get: (_, key) => key === "DB" ? database : process.env[String(key)],
});
