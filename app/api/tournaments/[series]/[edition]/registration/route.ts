import { getRegistration, postRegistration } from "@/lib/tournament-api/registration";
import { withTournamentScope, type TournamentParams } from "@/lib/tournament-api/route-scope";

export function GET(req: Request, { params }: { params: Promise<TournamentParams> }) {
  return withTournamentScope(params, (scope) => getRegistration(req, scope));
}
export function POST(req: Request, { params }: { params: Promise<TournamentParams> }) {
  return withTournamentScope(params, (scope) => postRegistration(req, scope));
}
