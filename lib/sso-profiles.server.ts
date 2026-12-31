import 'server-only';
import { RuleError } from './rules';

/** The most accounts SSO answers for in one request. */
const lookupLimit = 100;

/** Asks SSO for public profiles. Any failure is one error that never carries upstream details, configuration or accounts. */
async function lookupProfiles(path: string, body: Record<string, readonly string[]>, caching: RequestInit): Promise<unknown[]> {
  const { SSO_ISSUER, SSO_CLIENT_ID, SSO_CLIENT_SECRET } = process.env;
  const unavailable = () => new RuleError('暂时无法获取昵称，请稍后重试。', 503);
  try {
    if (!SSO_ISSUER || !SSO_CLIENT_ID || !SSO_CLIENT_SECRET) throw unavailable();
    const issuer = new URL(SSO_ISSUER);
    const local = issuer.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(issuer.hostname);
    if ((issuer.protocol !== 'https:' && !local) || issuer.username || issuer.password || issuer.search || issuer.hash)
      throw unavailable();
    const response = await fetch(new URL(path, issuer), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Service-ID': SSO_CLIENT_ID, 'X-Service-Key': SSO_CLIENT_SECRET },
      body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000), ...caching,
    });
    if (!response.ok) throw unavailable();
    const answer: unknown = await response.json();
    if (!answer || typeof answer !== 'object' || !('users' in answer) || !Array.isArray(answer.users)) throw unavailable();
    return answer.users;
  } catch {
    throw unavailable();
  }
}

/** The nickname of each requested account, by the field that identifies it in the answer. */
function nicknamesBy(key: 'id' | 'username', requested: readonly string[], users: unknown[]) {
  const wanted = new Set(requested), names = new Map<string, string>();
  for (const user of users as (Record<string, unknown> | null)[]) {
    const account = user?.[key], nickname = user?.nickname;
    if (typeof account === 'string' && wanted.has(account) && typeof nickname === 'string' && nickname.trim())
      names.set(account, nickname);
  }
  return names;
}

/** Public SSO nicknames only. Login usernames are never display fallbacks. */
export async function organizerNicknames(usernames: readonly string[]): Promise<string[]> {
  if (!usernames.length) return [];
  const unavailable = () => new RuleError('暂时无法获取主办方昵称，请稍后重试。', 503);
  // Only public nicknames may be cached. Permission introspection remains no-store.
  const users = await lookupProfiles('/internal/v1/users/lookup-by-username', { usernames }, { next: { revalidate: 60 } })
    .catch(() => { throw unavailable(); });
  const names = nicknamesBy('username', usernames, users);
  return usernames.map(username => {
    const nickname = names.get(username);
    if (!nickname) throw unavailable();
    return nickname;
  });
}

/** Current nicknames by SSO account ID. Deleted and disabled accounts are missing from the result. */
export async function nicknamesById(userIds: readonly string[]): Promise<Map<string, string>> {
  const batches: string[][] = [];
  for (let i = 0; i < userIds.length; i += lookupLimit) batches.push(userIds.slice(i, i + lookupLimit));
  const users = await Promise.all(batches.map(batch =>
    lookupProfiles('/internal/v1/users/lookup-by-id', { userIds: batch }, { cache: 'no-store' })));
  return nicknamesBy('id', userIds, users.flat());
}
