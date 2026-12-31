import { z } from 'zod';
import type { StoredTournament } from './tournament';
import type { CenturyLink } from './centurylink';
import type { RegistrationOnly } from './registration-only';

const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const group = z.enum(['siamese', 'tabby', 'ragdoll']);
const ref = z.object({ id: z.string().min(1), seed: z.number().int().positive() }).strict().nullable();
const player = z.object({ id: z.string().min(1), name: z.string(), seed: z.number().int().positive(), rating: z.number().finite() }).strict();
const stateSchema = z.object({
  revision, updatedAt: z.string(),
  rosters: z.object({ siamese: z.array(player), tabby: z.array(player), ragdoll: z.array(player) }).strict(),
  matches: z.array(z.object({
    id: z.string().min(1), revision: revision.optional(), group,
    round: z.number().int().nonnegative(), index: z.number().int().nonnegative(),
    a: ref, b: ref, status: z.enum(['pending', 'live', 'complete', 'bye']),
    winner: z.string().nullable(), station: z.string(), published: z.boolean(),
    picks: z.tuple([z.array(z.string()), z.array(z.string())]), bans: z.tuple([z.string(), z.string()]),
    scores: z.array(z.object({ songId: z.string(), a: z.number().int().nonnegative().nullable(), b: z.number().int().nonnegative().nullable() }).strict()),
    updatedAt: z.string().nullable(),
  }).strict()),
}).strict();

const clSongs = z.array(z.string());
const clStateSchema = z.object({
  format: z.literal('centurylink'), revision, updatedAt: z.string(),
  players: z.array(z.object({ id: z.string().min(1), name: z.string(), rankingScore: z.number().int().nonnegative().nullable() }).strict()),
  ranking: z.object({ status: z.enum(['pending', 'live', 'complete']), seeds: z.array(z.string()), updatedAt: z.string().nullable() }).strict(),
  matches: z.array(z.object({
    id: z.string().min(1), revision: revision.optional(), group: z.literal('main'),
    round: z.number().int().min(1).max(3), index: z.number().int().positive(),
    a: z.string().nullable(), b: z.string().nullable(), status: z.enum(['pending', 'live', 'complete', 'bye']),
    winner: z.string().nullable(), station: z.string(), published: z.boolean(),
    bans: z.tuple([clSongs, clSongs]), picks: z.tuple([clSongs, clSongs]),
    scores: z.array(z.object({ songId: z.string(), a: z.number().int().nonnegative().nullable(), b: z.number().int().nonnegative().nullable() }).strict()),
    updatedAt: z.string().nullable(),
  }).strict()),
}).strict();

const registrationOnlySchema = z.object({
  format: z.literal('registration'), revision, updatedAt: z.string(), matches: z.tuple([]),
}).strict();

const insist = (ok: unknown) => { if (!ok) throw new Error('Invalid tournament storage structure'); };

export function validateCenturyLink(value: unknown, expectedRevision: number): CenturyLink {
  const result = clStateSchema.safeParse(value);
  if (!result.success) throw new Error('Invalid tournament storage structure');
  const state = result.data;
  insist(state.revision === expectedRevision);
  const players = new Set(state.players.map(p => p.id));
  insist(players.size === state.players.length);
  insist(new Set(state.matches.map(m => m.id)).size === state.matches.length);
  insist(new Set(state.matches.map(m => m.index)).size === state.matches.length);
  insist(state.ranking.seeds.every(id => players.has(id)) && new Set(state.ranking.seeds).size === state.ranking.seeds.length);
  for (const m of state.matches) {
    insist((m.revision ?? 0) <= state.revision);
    for (const slot of [m.a, m.b]) if (slot) insist(players.has(slot));
    insist(m.winner === null || m.winner === m.a || m.winner === m.b);
  }
  return value as CenturyLink;
}
const formatOf = (value: unknown) => value && typeof value === 'object' ? (value as { format?: unknown }).format : undefined;

export function validateStoredTournament(value: unknown, expectedRevision: number): StoredTournament | CenturyLink | RegistrationOnly {
  if (formatOf(value) === 'centurylink') return validateCenturyLink(value, expectedRevision);
  if (formatOf(value) === 'registration') {
    const result = registrationOnlySchema.safeParse(value);
    insist(result.success && result.data.revision === expectedRevision);
    return value as RegistrationOnly;
  }
  const result = stateSchema.safeParse(value);
  if (!result.success) throw new Error('Invalid tournament storage structure');
  const state = result.data;
  insist(state.revision === expectedRevision);
  const players = new Map(Object.entries(state.rosters).flatMap(([g, rows]) => rows.map(p => [p.id, g] as const)));
  insist(players.size === Object.values(state.rosters).flat().length);
  insist(new Set(state.matches.map(m => m.id)).size === state.matches.length);
  insist(new Set(state.matches.map(m => JSON.stringify([m.group, m.round, m.index]))).size === state.matches.length);
  for (const m of state.matches) {
    insist((m.revision ?? 0) <= state.revision);
    for (const slot of [m.a, m.b]) if (slot) insist(players.get(slot.id) === m.group);
    insist(m.winner === null || m.winner === m.a?.id || m.winner === m.b?.id);
  }
  // Return the original object: migration must not normalize missing fields or legacy song IDs.
  return value as StoredTournament;
}
