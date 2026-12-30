// Complete .next/standalone after `next build`: Next.js leaves static assets to a CDN by default,
// while this deployment serves everything from one process. Also bundles the maintenance CLI.
import { cpSync } from 'node:fs';
import { build } from 'esbuild';

const target = '.next/standalone';
cpSync('public', `${target}/public`, { recursive: true });
cpSync('.next/static', `${target}/.next/static`, { recursive: true });
await build({ entryPoints: ['scripts/manage.ts'], bundle: true, platform: 'node', format: 'esm', outfile: `${target}/manage.mjs`, logLevel: 'warning' });
