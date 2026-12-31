import { getRegistrations, postRegistrations } from "@/lib/tournament-api/registration";
import { withTournamentScope, type TournamentParams } from "@/lib/tournament-api/route-scope";

export function GET(req: Request, { params }: { params: Promise<TournamentParams> }) {
  return withTournamentScope(params, (scope) => getRegistrations(req, scope));
}
export function POST(req: Request, { params }: { params: Promise<TournamentParams> }) {
  return withTournamentScope(params, (scope) => postRegistrations(req, scope));
}
