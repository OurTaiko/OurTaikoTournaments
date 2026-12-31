import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const dir = await mkdtemp(tmpdir() + '/tournament-registration-');
const model = 'v2', origin = 'http://127.0.0.1:5192';
Object.assign(process.env, {
  DATABASE_PATH: dir + '/test.sqlite', DEMO_MODE: 'true', APP_ORIGIN: origin,
  SSO_ISSUER: 'https://sso.example', SSO_CLIENT_ID: 'test-client', SSO_CLIENT_SECRET: 'test-only',
  SAKURA_SERVICE_ID: 'svc', SAKURA_SERVICE_KEY: 'svc-key',
  SAKURA_RATING_MOCK_URL: 'http://127.0.0.1:5999/rating',
});
const originalFetch = globalThis.fetch, originalError = console.error;
const logs = [];
console.error = (...args) => logs.push(args.join(' '));
try {
  await build({ stdin: { contents: `
    export * from './lib/registration';
    export * from './lib/sakura-rating.server';
    export {nicknamesById} from './lib/sso-profiles.server';
    export {db} from './lib/store';
    export {tournamentState} from './lib/tournament';
    export {makeTournament} from './lib/tournament-seed';
    export * as own from './app/api/tournaments/[series]/[edition]/registration/route';
    export * as all from './app/api/tournaments/[series]/[edition]/registrations/route';
    export {GET as tournament} from './app/api/tournaments/[series]/[edition]/route';
  `, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', conditions: ['react-server'], outfile: dir + '/test.cjs' });
  const api = (await import(dir + '/test.cjs')).default;
  const db = api.db();
  const body = JSON.stringify(api.tournamentState(api.makeTournament(true)));
  await db.createTournament({ id: 'demo', revision: 0, body }, { organizers: ['host'], admins: [] });

  // Two players and one organizer, each a verified SSO account.
  const ids = { alice: 'a'.repeat(32), bob: 'b'.repeat(32), host: 'c'.repeat(32) };
  for (const [name, sub] of Object.entries(ids))
    await db.saveSession({ id: name, body: JSON.stringify({ kind: 'user', sub, token: name, username: name }), expires: Date.now() + 3600000 });
  await db.saveSession({ id: 'demo-session', body: JSON.stringify({ kind: 'demo', sub: 'local-demo', username: 'demo', name: 'demo' }), expires: Date.now() + 600000 });

  const sync = { rating: 87.6543, model, sampleCount: 120, source: 'sync', scoresUpdatedAt: '2026-12-30T12:00:00.000Z' };
  let answer = () => Response.json({ code: 'OK', data: { id: ids.alice, ...sync } });
  let ratingCalls = [];
  // Nicknames live in SSO only; a missing account is disabled or deleted there.
  const nicknames = { [ids.alice]: 'alice昵称', [ids.bob]: 'bob昵称', [ids.host]: 'host昵称' };
  let lookups = [], ssoLookupUp = true;
  globalThis.fetch = async (url, options) => {
    if (new URL(url).pathname === '/internal/v1/web/introspect') {
      const token = JSON.stringify([options.headers, options.body]);
      const name = Object.keys(ids).find(key => token.includes(key));
      assert(name, 'Introspection must carry the session token');
      return Response.json({ user: { id: ids[name], username: name, nickname: name + '昵称', isAdmin: false }, expiresAt: new Date(Date.now() + 60000).toISOString() });
    }
    if (new URL(url).pathname === '/internal/v1/users/lookup-by-id') {
      const { userIds } = JSON.parse(options.body);
      lookups.push(userIds);
      assert.equal(options.cache, 'no-store');
      assert(userIds.length <= 100 && userIds.every(id => /^[0-9a-f]{32}$/.test(id)), 'SSO refuses the whole request otherwise');
      if (!ssoLookupUp) return new Response('secret-detail', { status: 502 });
      return Response.json({ users: userIds.filter(id => nicknames[id]).map(id => ({ id, nickname: nicknames[id], avatarUrl: '' })) });
    }
    ratingCalls.push({ url: String(url), headers: options.headers, body: JSON.parse(options.body) });
    return answer();
  };
  const params = { params: Promise.resolve({ series: 'hachicats', edition: '20260927' }) };
  const call = async (route, who, action, headers = {}) => {
    const response = await route[action === undefined ? 'GET' : 'POST'](new Request(origin + '/api/tournaments/hachicats/20260927/x', {
      method: action === undefined ? 'GET' : 'POST',
      headers: { ...(who && { Cookie: 'hachicats_session=' + who }), ...(action !== undefined && { Origin: origin }), ...headers },
      ...(action !== undefined && { body: typeof action === 'string' ? action : JSON.stringify(action) }),
    }), params);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, ...await response.json() };
  };
  const submit = (version, change = {}) => ({ type: 'submit', version, note: '只给主办方看', ...change });

  // Closed by default; only organizers of this event can open it.
  let r = await call(api.own, null);
  assert.deepEqual([r.open, r.accepting, r.ended, r.mine], [false, false, false, null]);
  assert.equal((await call(api.own, 'alice', submit(null))).status, 409);
  const settings = (version, change = {}) => ({ type: 'settings', version, open: true, closesAt: null, notice: '说明', code: '', ...change });
  assert.equal((await call(api.all, null, settings(null))).status, 401);
  assert.equal((await call(api.all, 'alice', settings(null))).status, 403);
  assert.equal((await call(api.all, 'host', settings(null), { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(api.all, 'host', settings(null, { notice: 'x'.repeat(501) }))).status, 400);
  r = await call(api.all, 'host', settings(null));
  assert.equal(r.status, 200);
  let settingsVersion = r.settingsVersion;
  assert.equal((await call(api.all, 'host', settings(null))).status, 409, 'A stale settings form must not overwrite');

  // Submitting: verified account, valid content, one entry per account.
  assert.equal((await call(api.own, null, submit(null))).status, 401);
  assert.equal((await call(api.own, 'alice', submit(null), { Origin: 'https://evil.example' })).status, 403);
  for (const bad of ['{', submit(null, { note: 'x'.repeat(201) })])
    assert.equal((await call(api.own, 'alice', bad)).status, 400);
  for (const injected of [{ rating: 99 }, { status: 'approved' }, { userId: ids.bob }, { group: '虎斑' }, { name: '自己填的名字' }, { nickname: '自己填的名字' }])
    assert.equal((await call(api.own, 'alice', submit(null, injected))).status, 400, 'Players cannot enter a name or rating, or review themselves');
  assert.equal((await call(api.own, 'alice', 'x'.repeat(9000))).status, 413);
  assert.equal((await call(api.own, 'alice', { type: 'rating', version: 'none' })).status, 409, 'A rating needs an entry first');
  assert.equal(ratingCalls.length, 0);
  r = await call(api.own, 'alice', submit(null));
  assert.deepEqual([r.status, r.mine.status, r.mine.rating], [200, 'pending', null]);
  assert.deepEqual(JSON.parse((await db.getRegistration('demo', ids.alice)).body),
    { note: '只给主办方看', rating: null, status: 'pending', reviewNote: '' }, 'No name is stored, only the account ID as the key');
  assert.equal((await call(api.own, 'alice', submit(null))).status, 409);
  assert.equal((await db.listRegistrations('demo')).length, 1);

  // Rating: read by the server for the verified account, full precision kept.
  r = await call(api.own, 'alice', { type: 'rating', version: r.mine.version });
  assert.equal(r.status, 200);
  assert.deepEqual(ratingCalls, [{ url: 'http://127.0.0.1:5999/rating', body: { id: ids.alice },
    headers: { 'Content-Type': 'application/json', 'X-Service-ID': 'svc', 'X-Service-Key': 'svc-key' } }]);
  assert.deepEqual([r.mine.rating.value, r.mine.rating.source, r.mine.rating.sampleCount], [87.6543, 'sync', 120]);
  let mine = r.mine;

  // Nothing about entries leaks to other visitors or into the public event.
  assert.equal((await call(api.own, null)).mine, null);
  assert.equal((await call(api.own, 'bob')).mine, null);
  assert.equal((await call(api.all, null)).status, 401);
  assert.equal((await call(api.all, 'alice')).status, 403);
  const publicEvent = await (await api.tournament(new Request(origin + '/api/tournaments/hachicats/20260927'), params)).text();
  for (const secret of ['alice昵称', ids.alice, '只给主办方看']) assert(!publicEvent.includes(secret));

  // Review, and a player change that sends the entry back to pending.
  const review = (version, change = {}) => ({ type: 'review', userId: ids.alice, version, status: 'approved', reviewNote: '欢迎', ...change });
  assert.equal((await call(api.all, 'alice', review(mine.version))).status, 403);
  assert.equal((await call(api.all, 'host', review(mine.version, { rating: 99 }))).status, 400, 'Organizers cannot enter a rating either');
  r = await call(api.all, 'host', review(mine.version));
  assert.deepEqual([r.status, r.registrations[0].status, r.registrations[0].userId], [200, 'approved', ids.alice]);
  assert.equal((await call(api.all, 'host', review(mine.version))).status, 409, 'A review of an outdated entry is refused');
  mine = (await call(api.own, 'alice')).mine;
  assert.deepEqual([mine.status, mine.reviewNote], ['approved', '欢迎']);

  // Names are read from SSO each time: a rename shows at once and leaves the approval alone.
  assert.equal(r.registrations[0].nickname, 'alice昵称');
  nicknames[ids.alice] = '爱丽丝改名';
  r = await call(api.all, 'host');
  assert.deepEqual([r.registrations[0].nickname, r.registrations[0].status], ['爱丽丝改名', 'approved']);
  // Without a name the list stays usable, whether SSO is down or the account is gone.
  ssoLookupUp = false;
  r = await call(api.all, 'host', review(mine.version));
  assert.deepEqual([r.status, r.registrations[0].nickname, r.registrations[0].userId], [200, null, ids.alice]);
  assert(!JSON.stringify(r).includes('secret-detail'));
  ssoLookupUp = true;
  delete nicknames[ids.alice];
  assert.equal((await call(api.all, 'host')).registrations[0].nickname, null);
  nicknames[ids.alice] = 'alice昵称';
  // SSO answers for at most 100 accounts at a time.
  const many = Array.from({ length: 230 }, (_, i) => i.toString(16).padStart(32, '0'));
  for (const id of many) nicknames[id] = '选手' + id;
  lookups = [];
  assert.equal((await api.nicknamesById(many)).size, 230);
  assert.deepEqual(lookups.map(batch => batch.length), [100, 100, 30]);
  assert.equal((await api.nicknamesById([])).size, 0);
  assert.equal(lookups.length, 3, 'An empty list asks nothing');

  mine = (await call(api.own, 'alice', submit(r.registrations[0].version, { note: '改过的备注' }))).mine;
  assert.deepEqual([mine.status, mine.note, mine.reviewNote, mine.rating.value], ['pending', '改过的备注', '', 87.6543]);

  // Hand-entered scores count like synced ones; a new rating needs a new review.
  const manual = () => Response.json({ code: 'OK', data: { id: ids.alice, ...sync, source: 'manual' } });
  answer = manual;
  mine = (await call(api.own, 'alice', { type: 'rating', version: mine.version })).mine;
  assert.equal(mine.rating.source, 'manual');
  r = await call(api.all, 'host', review(mine.version));
  assert.equal(r.registrations[0].status, 'approved');
  mine = (await call(api.own, 'alice', { type: 'rating', version: r.registrations[0].version })).mine;
  assert.deepEqual([mine.rating.source, mine.status], ['manual', 'pending']);

  // Any refusal or odd answer leaves the entry untouched and tells the player what to do.
  const refuse = (code, status) => () => Response.json({ code, message: 'secret-detail' }, { status });
  const good = { id: ids.alice, ...sync };
  for (const [reply, status] of [
    [refuse('CONSENT_REQUIRED', 403), 409], [refuse('NOT_FOUND', 404), 409], [refuse('PLAYER_NOT_BOUND', 409), 409],
    [refuse('RATE_LIMITED', 429), 429], [refuse('UNAVAILABLE', 503), 503], [refuse('SERVICE_UNAUTHORIZED', 401), 503],
    [refuse('constructor', 400), 503], [() => new Response('<html>', { status: 502 }), 503], [() => { throw new TypeError('secret-detail'); }, 503],
    [() => Response.json({ code: 'OK', data: { ...good, id: ids.bob } }), 503],
    [() => Response.json({ code: 'OK', data: { ...good, model: 'v1' } }), 503],
    [() => Response.json({ code: 'OK', data: { ...good, rating: 101 } }), 503],
    [() => Response.json({ code: 'OK', data: { ...good, rating: null } }), 409],
  ]) {
    answer = reply;
    const failed = await call(api.own, 'alice', { type: 'rating', version: mine.version });
    assert.equal(failed.status, status);
    assert(!JSON.stringify(failed).includes('secret-detail'));
  }
  assert.deepEqual((await call(api.own, 'alice')).mine, mine);
  for (const secret of ['svc-key', 'secret-detail', ids.alice]) assert(!logs.join('\n').includes(secret));

  // The entry changed while Viewer was answering: the newer content wins.
  answer = async () => { mine = (await call(api.own, 'alice', submit(mine.version, { note: '新备注' }))).mine; return manual(); };
  assert.equal((await call(api.own, 'alice', { type: 'rating', version: mine.version })).status, 409);
  assert.equal((await call(api.own, 'alice')).mine.note, '新备注');

  // After the deadline players are locked out; organizers still review.
  r = await call(api.all, 'host', settings(settingsVersion, { closesAt: '2020-01-01T00:00:00.000Z' }));
  settingsVersion = r.settingsVersion;
  for (const action of [submit(mine.version), { type: 'rating', version: mine.version }, { type: 'withdraw', version: mine.version }])
    assert.equal((await call(api.own, 'alice', action)).status, 409);
  r = await call(api.all, 'host', review(mine.version, { status: 'rejected' }));
  assert.equal(r.registrations[0].status, 'rejected');
  settingsVersion = (await call(api.all, 'host', settings(settingsVersion))).settingsVersion;

  // Withdrawing deletes the data, and an old version can never touch a later entry.
  mine = (await call(api.own, 'alice')).mine;
  r = await call(api.own, 'alice', { type: 'withdraw', version: mine.version });
  assert.equal(r.mine, null);
  assert.equal(await db.getRegistration('demo', ids.alice), null);
  await call(api.own, 'alice', submit(null));
  assert.equal((await call(api.own, 'alice', { type: 'withdraw', version: mine.version })).status, 409);

  // Sign-up code: needed to join, never shown to players, and changing it leaves existing entries alone.
  assert.equal((await call(api.all, 'host', settings(settingsVersion, { code: 'abc' }))).status, 400);
  r = await call(api.all, 'host', settings(settingsVersion, { code: 'Neko-2027' }));
  assert.equal(r.settings.code, 'Neko-2027');
  settingsVersion = r.settingsVersion;
  for (const who of [null, 'bob', 'alice']) {
    r = await call(api.own, who);
    assert.equal(r.codeRequired, true);
    assert(!JSON.stringify(r).includes('Neko-2027'), 'Players must not be able to read the code');
  }
  assert.equal((await call(api.own, 'alice', submit(r.mine.version, { note: '已报名' }))).status, 200, 'Existing entries never need the code');
  assert.equal((await call(api.own, 'bob', submit(null))).status, 403);
  assert.equal((await call(api.own, 'bob', submit(null, { code: 'neko-2026' }))).status, 403);
  assert.equal(await db.getRegistration('demo', ids.bob), null);
  r = await call(api.own, 'bob', submit(null, { code: ' ｎｅｋｏ-2027 ' }));
  assert.equal(r.status, 200, 'Case and full-width characters are forgiven');
  assert(!(await db.getRegistration('demo', ids.bob)).body.includes('2027'), 'The code is not stored with the entry');
  await call(api.own, 'bob', { type: 'withdraw', version: r.mine.version });
  for (let i = 0; i < 9; i++) assert.equal((await call(api.own, 'bob', submit(null, { code: 'wrong' + i }))).status, 403);
  assert.equal((await call(api.own, 'bob', submit(null, { code: 'Neko-2027' }))).status, 429, 'Guessing is limited per account');
  assert.equal((await call(api.own, 'host', submit(null, { code: 'Neko-2027' }))).status, 200);
  const now = Date.now;
  try {
    Date.now = () => now() + 10 * 60_000 + 1000;
    assert.equal((await call(api.own, 'bob', submit(null, { code: 'Neko-2027' }))).status, 200);
  } finally { Date.now = now; }
  await call(api.all, 'host', settings(settingsVersion));

  // The demo identity is not a real account, so the mock gets a placeholder.
  r = await call(api.own, 'demo-session', submit(null));
  assert.equal((await call(api.all, 'host')).registrations.find(entry => entry.userId === 'local-demo').nickname, '本地演示管理员');
  ratingCalls = []; answer = () => Response.json({ code: 'OK', data: { ...good, id: '0'.repeat(32) } });
  assert.equal((await call(api.own, 'demo-session', { type: 'rating', version: r.mine.version })).status, 200);
  assert.deepEqual(ratingCalls[0].body, { id: '0'.repeat(32) });

  // Demo never reaches the real Viewer; production never reaches the mock.
  process.env.SAKURA_RATING_MOCK_URL = 'https://viewer.sakura-bot.cn/api/partner/ourtaiko/rating';
  assert.equal(api.sakuraRatingAvailable(true), false);
  ratingCalls = []; answer = () => Response.json({ code: 'OK', data: good });
  await assert.rejects(api.fetchSakuraRating(ids.alice, true), error => error.status === 503);
  assert.equal(ratingCalls.length, 0);
  process.env.SAKURA_RATING_MOCK_URL = 'http://127.0.0.1:5999/rating';
  assert.equal((await api.fetchSakuraRating(ids.alice, false)).value, 87.6543);
  assert.equal(ratingCalls[0].url, 'https://viewer.sakura-bot.cn/api/partner/ourtaiko/rating');
  delete process.env.SAKURA_SERVICE_KEY;
  assert.equal(api.sakuraRatingAvailable(false), false);

  // Finished events accept nothing, even with open settings, and demo entries stay in the demo.
  process.env.DEMO_MODE = 'false';
  await db.createTournament({ id: 'hachicats-20260927', revision: 0, body }, { organizers: ['host'], admins: [] });
  await db.saveRegistrationSettings({ tournamentId: 'hachicats-20260927', version: 'v', body: JSON.stringify({ open: true, closesAt: null, groups: ['虎斑'], notice: '' }) }, null);
  r = await call(api.own, 'alice');
  assert.deepEqual([r.ended, r.accepting, r.mine], [true, false, null]);
  assert(!('groups' in r), 'Settings saved by an earlier version still load, without the retired groups');
  assert.equal((await call(api.own, 'alice', submit(null))).status, 409);
  assert.equal((await call(api.all, 'host', settings('v'))).status, 409);
  assert.deepEqual((await call(api.all, 'host')).registrations, []);
  console.log('PASS registration access, validation, review and version conflicts, sign-up code, deadline and withdrawal; nicknames come only from SSO and ratings only from Viewer for the verified account, with demo and production kept apart.');
} finally {
  globalThis.fetch = originalFetch; console.error = originalError;
  await rm(dir, { recursive: true, force: true });
}
