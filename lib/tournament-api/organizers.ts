import 'server-only';
import centurylink20261227 from '@/data/archive/centurylink-20261227.json';
import hachicats20260927 from '@/data/archive/hachicats-20260927.json';
import { RuleError } from '../rules';
import { organizerNicknames } from '../sso-profiles.server';
import { db } from '../store';
import { tournamentStorageId, type TournamentScope } from '../tournament-scope';

/** Finished events publish the nicknames frozen with their results. */
const archivedNames = new Map([hachicats20260927, centurylink20261227].map(archive => [archive.id, archive.organizerNames]));

/** Live events resolve the configured usernames through SSO on every request. */
export async function liveOrganizerNames(scope: TournamentScope) {
  const people = await db().getTournamentPeople(tournamentStorageId(scope));
  // Demo events are created on first use, so there may be nobody to name yet.
  if (!people && scope.demo) return [];
  if (!people) throw new RuleError('赛事不存在。', 404);
  return organizerNicknames(people.organizers);
}

export async function getOrganizers(scope: TournamentScope) {
  return Response.json({ organizerNames: archivedNames.get(scope.tournamentId) ?? await liveOrganizerNames(scope) },
    { headers: { 'Cache-Control': 'no-store' } });
}
