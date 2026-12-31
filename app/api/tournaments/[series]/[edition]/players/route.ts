import * as handlers from "@/lib/tournament-api/players";
import { withMatchScope, type TournamentParams } from "@/lib/tournament-api/route-scope";

export function POST(req: Request, { params }: { params: Promise<TournamentParams> }) {
  return withMatchScope(params, (scope) => handlers.POST(req, scope));
}
