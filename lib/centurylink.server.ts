import 'server-only';
import { tournamentStorageId, type TournamentScope } from './tournament-scope';
import { db } from './store';
import { RuleError } from './rules';
import { validateCenturyLink } from './tournament-schema';
import { demoCenturyLinkSongLibrary, parseCenturyLinkSongLibrary, type CenturyLinkSongLibrary } from './centurylink-song-library';
import { songMetadata } from './song-catalog.server';
import { resolveSong, type SongCatalog } from './songs';
import {
  clDesignatedFor, clDesignatedKeys, clPools, clSpecialId, makeCenturyLink,
  type CenturyLink, type ClDesignatedKey, type ClMatch,
} from './centurylink';

/** Public sample roster for local demos only. */
const demoPlayers = ['鼓王', '咚咚', '咔咔', '连打怪', '里谱面', '满连', '良率', '鼓棒'].map((name, index) => ({
  id: `cl-demo-${index + 1}`, name, rankingScore: null,
}));

export async function readCenturyLink(scope: TournamentScope): Promise<CenturyLink> {
  const id = tournamentStorageId(scope);
  let row = await db().getTournament(id);
  if (!row) {
    // A real event is provisioned explicitly (npm run manage); a request must never create one.
    if (!scope.demo) throw new Error('Tournament has not been provisioned');
    await db().createTournament({ id, revision: 0, body: JSON.stringify(makeCenturyLink(demoPlayers)) });
    row = await db().getTournament(id);
  }
  return validateCenturyLink(JSON.parse(row!.body), row!.revision);
}

export async function writeCenturyLink(next: CenturyLink, previous: number, scope: TournamentScope) {
  const updated = await db().updateTournament({ id: tournamentStorageId(scope), revision: next.revision, body: JSON.stringify(next) }, previous);
  if (!updated) throw new RuleError('赛况刚被另一位工作人员更新，请刷新后重试。', 409);
}

export async function readCenturyLinkSongLibrary(scope: TournamentScope): Promise<CenturyLinkSongLibrary> {
  const id = tournamentStorageId(scope);
  let library = await db().getSongLibrary(id);
  if (!library && scope.demo) {
    await db().createSongLibrary(demoCenturyLinkSongLibrary(id));
    library = await db().getSongLibrary(id);
  }
  if (!library) throw new Error('Song library has not been configured');
  if (library.id !== id) throw new Error('Song library scope mismatch');
  return parseCenturyLinkSongLibrary(library);
}

type Metadata = Awaited<ReturnType<typeof songMetadata>>['metadata'];
const designatedSong = (library: CenturyLinkSongLibrary, key: ClDesignatedKey, metadata: Metadata) =>
  resolveSong(clSpecialId(key), library.designated[key], metadata);

/** The organiser has announced all CenturyLink songs, including designated and tiebreak songs. */
export async function publicCenturyLinkCatalog(scope: TournamentScope) {
  const [library, state] = await Promise.all([readCenturyLinkSongLibrary(scope), songMetadata()]);
  const catalog: SongCatalog = Object.fromEntries(library.songs.map(ref => [ref.id, resolveSong(ref.id, ref, state.metadata)]));
  for (const key of clDesignatedKeys) catalog[clSpecialId(key)] = designatedSong(library, key, state.metadata);
  return { catalog, pools: clPools, updatedAt: state.updatedAt, stale: state.stale,
    incomplete: Object.values(catalog).some(song => song.stars === null) };
}

/** The match editor's stage pool and designated song, if any. */
export async function adminMatchSongs(match: ClMatch, scope: TournamentScope) {
  const [library, { metadata }] = await Promise.all([readCenturyLinkSongLibrary(scope), songMetadata()]);
  const key = clDesignatedFor(match.id);
  return {
    pool: clPools[match.round].map(id => resolveSong(id, library.songs.find(song => song.id === id)!, metadata)),
    designated: key ? designatedSong(library, key, metadata) : null,
  };
}
