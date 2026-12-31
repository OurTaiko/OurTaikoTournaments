// Local stand-in for Sakura Taiko Viewer's rating endpoint (docs/SAKURA-RATING-API.md).
//   node scripts/mock-sakura-rating.mjs [port=5999]
// Each request returns the next answer below, so every state can be clicked through in the browser.
import { createServer } from 'node:http';

const model = 'v2';
const ok = (rating, source) => id => [200, { code: 'OK', data: { id, rating, model, sampleCount: 128, source, scoresUpdatedAt: new Date(Date.now() - 86400_000).toISOString() } }];
const refuse = (status, code) => () => [status, { code, message: 'mock' }];
const answers = [refuse(403, 'CONSENT_REQUIRED'), ok(11.8437, 'sync'), ok(10.2378, 'manual'), refuse(503, 'UNAVAILABLE')];
let next = 0;

const port = Number(process.argv[2] ?? 5999);
createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const [status, answer] = req.headers['x-service-id'] === 'mock' && req.headers['x-service-key'] === 'mock'
    ? answers[next++ % answers.length](JSON.parse(body).id) : [401, { code: 'SERVICE_UNAUTHORIZED', message: 'mock' }];
  console.log(status, answer.code);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(answer));
}).listen(port, '127.0.0.1', () => console.log(`Mock rating endpoint: http://127.0.0.1:${port}/`));
