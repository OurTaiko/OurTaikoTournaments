// Atlas schemaVersion 3 documents <-> the SQLite event row. Migration only: delete scripts/atlas/
// (and the mongodb dev dependency) once production has moved off Atlas.
import type { StoredTournament } from '../../lib/tournament';
import type { CenturyLink } from '../../lib/centurylink';
import type { TournamentRow } from '../../lib/database';
import { validateCenturyLink, validateStoredTournament } from '../../lib/tournament-schema';

export type TournamentDocument = {
  _id: string; schemaVersion: 3; revision: number; updatedAt: string;
  groups: string[]; participantCount: number; matchCount: number;
  maintenance?: boolean;
  organizers?: string[]; admins?: string[];
  // Formats other than the original HachiCats layout keep event-level state here.
  format?: 'centurylink'; ranking?: CenturyLink['ranking'];
};
export type ParticipantDocument = Omit<StoredTournament['rosters']['siamese'][number], 'id'> & {
  _id: string; tournamentId: string; playerId: string; groupId: string; rosterOrder: number;
};
export type MatchDocument = Omit<StoredTournament['matches'][number], 'id'> & {
  _id: string; tournamentId: string; matchId: string; matchOrder: number;
};
// An unambiguous compound physical key. Public player/match IDs never change.
export const documentKey = (tournamentId: string, id: string) => JSON.stringify([tournamentId, id]);
const insist = (ok: unknown) => { if (!ok) throw new Error('Invalid tournament storage structure'); };

function splitCenturyLink(row: TournamentRow, state: CenturyLink) {
  const participants: ParticipantDocument[] = state.players.map(({ id, ...profile }, rosterOrder) => ({
    ...profile, _id: documentKey(row.id, id), tournamentId: row.id, playerId: id, groupId: 'main', rosterOrder,
  })) as unknown as ParticipantDocument[];
  const matches = state.matches.map(({ id, ...match }, matchOrder) => ({
    ...match, _id: documentKey(row.id, id), tournamentId: row.id, matchId: id, matchOrder,
  })) as unknown as MatchDocument[];
  const tournament: TournamentDocument = { _id: row.id, schemaVersion: 3, format: 'centurylink', revision: row.revision,
    updatedAt: state.updatedAt, groups: ['main'], participantCount: participants.length, matchCount: matches.length, ranking: state.ranking };
  return { tournament, participants, matches };
}

function joinCenturyLink(meta: TournamentDocument, participants: ParticipantDocument[], matches: MatchDocument[]): TournamentRow {
  insist(meta.groups.length === 1 && meta.groups[0] === 'main' && !!meta.ranking);
  const players = [...participants].sort((a, b) => a.rosterOrder - b.rosterOrder).map((row, index) => {
    const { _id, tournamentId, playerId, groupId, rosterOrder, ...profile } = row as unknown as Record<string, unknown> & ParticipantDocument;
    insist(tournamentId === meta._id && _id === documentKey(meta._id, playerId) && rosterOrder === index && groupId === 'main');
    return { id: playerId, ...profile };
  });
  const restored = [...matches].sort((a, b) => a.matchOrder - b.matchOrder).map((row, index) => {
    const { _id, tournamentId, matchId, matchOrder, ...match } = row;
    insist(tournamentId === meta._id && _id === documentKey(meta._id, matchId) && matchOrder === index);
    return { id: matchId, ...match };
  });
  const state = validateCenturyLink({ format: 'centurylink', revision: meta.revision, updatedAt: meta.updatedAt, players, ranking: meta.ranking, matches: restored }, meta.revision);
  return { id: meta._id, revision: meta.revision, body: JSON.stringify(state) };
}

export function splitTournament(row: TournamentRow) {
  const parsed = validateStoredTournament(JSON.parse(row.body), row.revision);
  if ('format' in parsed) {
    if (parsed.format === 'registration') throw new Error(`${row.id}: never stored in Atlas`);
    return splitCenturyLink(row, parsed);
  }
  const state = parsed;
  const groups = Object.keys(state.rosters);
  const participants: ParticipantDocument[] = Object.entries(state.rosters).flatMap(([groupId, players]) =>
    players.map(({ id, ...profile }, rosterOrder) => ({ ...profile, _id: documentKey(row.id, id), tournamentId: row.id, playerId: id, groupId, rosterOrder })));
  const matches: MatchDocument[] = state.matches.map(({ id, ...match }, matchOrder) => ({
    ...match, _id: documentKey(row.id, id), tournamentId: row.id, matchId: id, matchOrder,
  }));
  const tournament: TournamentDocument = { _id: row.id, schemaVersion: 3, revision: row.revision,
    updatedAt: state.updatedAt, groups, participantCount: participants.length, matchCount: matches.length };
  return { tournament, participants, matches };
}

export function joinTournament(meta: TournamentDocument, participants: ParticipantDocument[], matches: MatchDocument[]): TournamentRow {
  insist(meta.schemaVersion === 3 && participants.length === meta.participantCount && matches.length === meta.matchCount);
  if (meta.format === 'centurylink') return joinCenturyLink(meta, participants, matches);
  insist(meta.format === undefined);
  insist(new Set(meta.groups).size === meta.groups.length && meta.groups.every(g => ['siamese', 'tabby', 'ragdoll'].includes(g)));
  const rosters = Object.fromEntries(meta.groups.map(g => [g, []])) as unknown as StoredTournament['rosters'];
  for (const g of meta.groups) {
    const rows = participants.filter(p => p.groupId === g).sort((a, b) => a.rosterOrder - b.rosterOrder);
    for (const [index, row] of rows.entries()) {
      const { _id, tournamentId, playerId, groupId, rosterOrder, ...profile } = row;
      insist(tournamentId === meta._id && _id === documentKey(meta._id, playerId) && rosterOrder === index);
      rosters[groupId as keyof typeof rosters].push({ id: playerId, ...profile });
    }
  }
  insist(Object.values(rosters).flat().length === participants.length);
  const restored = [...matches].sort((a, b) => a.matchOrder - b.matchOrder).map((row, index) => {
    const { _id, tournamentId, matchId, matchOrder, ...match } = row;
    insist(tournamentId === meta._id && _id === documentKey(meta._id, matchId) && matchOrder === index);
    return { id: matchId, ...match };
  });
  const state = validateStoredTournament({ rosters, revision: meta.revision, updatedAt: meta.updatedAt, matches: restored }, meta.revision);
  return { id: meta._id, revision: meta.revision, body: JSON.stringify(state) };
}
