import 'server-only';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { demoViewer, viewer, type Viewer } from '../auth';
import type { RegistrationRow } from '../database';
import {
  acceptsRegistrations, closedSettings, codeMatches, registrationAction, registrationAdminAction, reviewRegistration,
  submitRegistration, withRating, type OwnRegistration, type Registration, type RegistrationAdminView,
  type RegistrationSettings, type RegistrationView,
} from '../registration';
import { RuleError } from '../rules';
import { fetchSakuraRating, sakuraRatingAvailable } from '../sakura-rating.server';
import { nicknamesById } from '../sso-profiles.server';
import { db, errorResponse, originCheck } from '../store';
import { requireTournamentAdmin } from '../tournament-access';
import { tournamentStorageId, type TournamentScope } from '../tournament-scope';
import { tournaments } from '../tournaments';

const headers = { 'Cache-Control': 'no-store' };
/** The local demo identity has no SSO subject; the mock only ever sees this placeholder. */
const demoSubject = '0'.repeat(32);

const conflict = () => new RuleError('内容刚被更新，请核对最新内容后重试。', 409);
const hasEnded = (scope: TournamentScope) =>
  !scope.demo && tournaments.find(event => event.id === scope.tournamentId)!.archived;

async function readSettings(id: string) {
  const row = await db().getRegistrationSettings(id);
  // Rows written by earlier versions lack newer fields and may hold retired ones (`groups`).
  const { open, closesAt, notice, code }: RegistrationSettings = { ...closedSettings, ...(row && JSON.parse(row.body)) };
  return { settings: { open, closesAt, notice, code }, version: row?.version ?? null };
}
const own = (row: RegistrationRow): OwnRegistration =>
  ({ ...JSON.parse(row.body) as Registration, version: row.version, updatedAt: row.updatedAt });

/** A list without names can still be read and reviewed, so failing to get them does not hide it. */
async function currentNicknames(userIds: string[]): Promise<Map<string, string>> {
  try {
    const names = await nicknamesById(userIds.filter(id => id !== demoViewer.id));
    return names.set(demoViewer.id, demoViewer.name);
  } catch (e) {
    if (e instanceof RuleError) return new Map();
    throw e;
  }
}

async function view(scope: TournamentScope, user: Viewer | null): Promise<RegistrationView> {
  const id = tournamentStorageId(scope);
  const { settings: { code, ...settings } } = await readSettings(id);
  const mine = user && await db().getRegistration(id, user.id);
  const ended = hasEnded(scope);
  return { ...settings, codeRequired: !!code, ended, accepting: !ended && acceptsRegistrations({ ...settings, code }, Date.now()),
    ratingAvailable: sakuraRatingAvailable(scope.demo), mine: mine ? own(mine) : null };
}
async function adminView(scope: TournamentScope): Promise<RegistrationAdminView> {
  const id = tournamentStorageId(scope);
  const [{ settings, version }, rows] = await Promise.all([readSettings(id), db().listRegistrations(id)]);
  const names = await currentNicknames(rows.map(row => row.userId));
  return { settings, settingsVersion: version,
    registrations: rows.map(row => ({ ...own(row), userId: row.userId, createdAt: row.createdAt,
      nickname: names.get(row.userId) ?? null })) };
}
/** Wrong codes per account. In memory is enough: one process serves the site, and a restart only forgives. */
const wrongCodes = new Map<string, number[]>();
const wrongCodeLimit = 10, wrongCodeWindow = 10 * 60_000;
function checkCode(settings: RegistrationSettings, code: string | undefined, userId: string) {
  if (!settings.code) return;
  if (!code) throw new RuleError('请填写报名码。', 403);
  const now = Date.now();
  for (const [id, times] of wrongCodes) if (now - times.at(-1)! >= wrongCodeWindow) wrongCodes.delete(id);
  const recent = (wrongCodes.get(userId) ?? []).filter(time => now - time < wrongCodeWindow);
  if (recent.length >= wrongCodeLimit) throw new RuleError('报名码错误次数过多，请 10 分钟后再试。', 429);
  if (codeMatches(settings, code)) return;
  wrongCodes.set(userId, [...recent, now]);
  throw new RuleError('报名码不正确，请核对主办方公布的报名码。', 403);
}
async function readAction<T extends z.ZodTypeAny>(req: Request, schema: T, message: string): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > 8192) throw new RuleError('请求过大。', 413);
  let input: unknown;
  try { input = JSON.parse(text); } catch { throw new RuleError('请求格式无效。'); }
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new RuleError(message);
  return parsed.data;
}

export async function getRegistration(req: Request, scope: TournamentScope) {
  try { return Response.json(await view(scope, await viewer(req)), { headers }); }
  catch (e) { return errorResponse(e); }
}

/** A player's own entry: submit or change it, read the rating from Viewer, or withdraw. */
export async function postRegistration(req: Request, scope: TournamentScope) {
  try {
    originCheck(req);
    const user = await viewer(req);
    if (!user) throw new RuleError('请先登录。', 401);
    const action = await readAction(req, registrationAction, '报名内容无效：备注最多 200 字。如果页面打开已久，请刷新后重试。');
    const id = tournamentStorageId(scope);
    const { settings } = await readSettings(id);
    if (hasEnded(scope)) throw new RuleError('赛事已结束，不再接受报名。', 409);
    if (!acceptsRegistrations(settings, Date.now())) throw new RuleError('现在不在报名时间内。如需修改，请联系主办方。', 409);
    const row = await db().getRegistration(id, user.id);
    if ((row?.version ?? null) !== action.version) throw conflict();
    const current = row && JSON.parse(row.body) as Registration;
    if (action.type === 'withdraw') {
      if (!await db().deleteRegistration(id, user.id, action.version)) throw conflict();
    } else {
      if (action.type === 'rating' && !current) throw new RuleError('请先提交报名，再获取 rating。', 409);
      // Only joining needs the code; changing it later never locks out players who already signed up.
      if (action.type === 'submit' && !current) checkCode(settings, action.code, user.id);
      const next = action.type === 'submit'
        ? submitRegistration(action, current)
        : withRating(current!, await fetchSakuraRating(user.demo ? demoSubject : user.id, scope.demo));
      const now = new Date().toISOString();
      const saved = await db().saveRegistration({ tournamentId: id, userId: user.id, version: randomUUID(),
        body: JSON.stringify(next), createdAt: now, updatedAt: now }, action.version);
      if (!saved) throw conflict();
    }
    return Response.json(await view(scope, user), { headers });
  } catch (e) { return errorResponse(e); }
}

export async function getRegistrations(req: Request, scope: TournamentScope) {
  try {
    await requireTournamentAdmin(req, scope);
    return Response.json(await adminView(scope), { headers });
  } catch (e) { return errorResponse(e); }
}

export async function postRegistrations(req: Request, scope: TournamentScope) {
  try {
    originCheck(req);
    await requireTournamentAdmin(req, scope);
    const action = await readAction(req, registrationAdminAction, '内容无效：说明最多 500 字，报名码为 4～40 字，审核留言最多 200 字。');
    if (hasEnded(scope)) throw new RuleError('赛事已结束，报名资料不能再修改。', 409);
    const id = tournamentStorageId(scope);
    if (action.type === 'settings') {
      const { open, closesAt, notice, code } = action;
      const settings: RegistrationSettings = { open, closesAt, notice, code };
      if (!await db().saveRegistrationSettings({ tournamentId: id, version: randomUUID(), body: JSON.stringify(settings) }, action.version)) throw conflict();
    } else {
      const row = await db().getRegistration(id, action.userId);
      if (!row || row.version !== action.version) throw conflict();
      const next = reviewRegistration(JSON.parse(row.body) as Registration, action);
      if (!await db().saveRegistration({ ...row, version: randomUUID(), body: JSON.stringify(next),
        updatedAt: new Date().toISOString() }, action.version)) throw conflict();
    }
    return Response.json(await adminView(scope), { headers });
  } catch (e) { return errorResponse(e); }
}
