import { getOrganizers } from '@/lib/tournament-api/organizers';
import { withTournamentScope, type TournamentParams } from '@/lib/tournament-api/route-scope';

export function GET(_req: Request, { params }: { params: Promise<TournamentParams> }) {
  return withTournamentScope(params, getOrganizers);
}
