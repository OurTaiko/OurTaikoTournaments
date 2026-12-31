import 'server-only';
import { z } from 'zod';
import type { SakuraRating } from './registration';
import { RuleError } from './rules';
import { runtime } from './runtime';

/** Agreed with Sakura in docs/SAKURA-RATING-API.md. */
const ratingUrl = 'https://viewer.sakura-bot.cn/api/partner/ourtaiko/rating';
/** "A · 完整原始 V2". Sakura agreed to use a new value for any other model. */
const ratingModel = 'v2';
const loopback = ['127.0.0.1', 'localhost', '[::1]'];

const answer = z.object({
  code: z.literal('OK'),
  data: z.object({
    id: z.string(),
    rating: z.number().finite().min(0).max(100).nullable(),
    model: z.string(),
    sampleCount: z.number().int().nonnegative(),
    source: z.enum(['sync', 'manual']),
    scoresUpdatedAt: z.string().datetime({ offset: true }).nullable(),
  }),
});
/** Refusals the player can act on. Everything else is ours or Viewer's to fix. */
const refusals: Record<string, [message: string, status: number]> = {
  CONSENT_REQUIRED: ['你还没有在 Sakura Taiko Viewer 允许读取 rating。请前往 Viewer 开启授权后再试。', 409],
  NOT_FOUND: ['Viewer 没有找到与你的 OurTaiko 账号关联的账号。请前往 Viewer 完成关联确认后再试。', 409],
  PLAYER_NOT_BOUND: ['你的 Viewer 账号还没有绑定鼓众 ID。请前往 Viewer 绑定后再试。', 409],
  RATE_LIMITED: ['查询过于频繁，请稍后再试。', 429],
  UNAVAILABLE: ['Viewer 正在计算或暂时不可用，请稍后再试。', 503],
};

function configuration(demo: boolean) {
  const { SAKURA_SERVICE_ID: id, SAKURA_SERVICE_KEY: key } = runtime;
  // A demo has no real account to ask about, so it may only talk to a mock on this machine.
  const url = demo ? runtime.SAKURA_RATING_MOCK_URL : ratingUrl;
  if (!id || !key || !url) return null;
  if (demo && !loopback.includes(new URL(url).hostname)) return null;
  return { id, key, url };
}
export const sakuraRatingAvailable = (demo: boolean) => configuration(demo) !== null;

/** `userId` must be the verified SSO subject of the player who asked, never request input. */
export async function fetchSakuraRating(userId: string, demo: boolean): Promise<SakuraRating> {
  const config = configuration(demo);
  if (!config) throw new RuleError('暂时还不能从 Sakura 获取 rating，请以后再来。', 503);
  const unavailable = (reason: string) => {
    // Codes only: neither the player nor the credentials belong in the log.
    console.error('Sakura rating request failed', reason);
    return new RuleError('暂时无法从 Sakura 获取 rating，请稍后再试。', 503);
  };
  let response: Response, body: unknown;
  try {
    response = await fetch(config.url, {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/json', 'X-Service-ID': config.id, 'X-Service-Key': config.key },
      body: JSON.stringify({ id: userId }),
    });
    body = await response.json();
  } catch (error) { throw unavailable(error instanceof Error ? error.name : 'Unknown'); }
  if (!response.ok) {
    const code = body && typeof body === 'object' && 'code' in body ? String(body.code) : '';
    if (Object.hasOwn(refusals, code)) throw new RuleError(...refusals[code]);
    throw unavailable(`HTTP ${response.status}`);
  }
  const parsed = answer.safeParse(body);
  if (!parsed.success || parsed.data.data.id !== userId) throw unavailable('unexpected answer');
  const { rating, model, source, sampleCount, scoresUpdatedAt } = parsed.data.data;
  if (model !== ratingModel) throw unavailable('unexpected model');
  if (rating === null) throw new RuleError('Viewer 里还没有可以计算 rating 的成绩。请先在 Viewer 同步成绩后再试。', 409);
  return { value: rating, model, source, sampleCount, scoresUpdatedAt, fetchedAt: new Date().toISOString() };
}
