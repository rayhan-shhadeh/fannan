// Orchestrates the e2e run: fixture API -> one production build per API state -> three web servers -> Playwright.
// Usage: pnpm --filter @fannan/web test:e2e   (needs Microsoft Edge; no browser download)
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startFixtureApi } from './fixture-api.mjs';

const require = createRequire(import.meta.url);
const next = require.resolve('next/dist/bin/next');
const playwright = require.resolve('@playwright/test/cli');
// E2E_PORT_BASE moves the whole port block (default 4310..4314) when another run still holds it.
const PORT_BASE = Number(process.env.E2E_PORT_BASE ?? 4310);
const API_PORT = PORT_BASE;
const states = [
  { mode: 'populated', port: PORT_BASE + 1, api: `http://127.0.0.1:${API_PORT}/populated/api/v1` },
  { mode: 'empty', port: PORT_BASE + 2, api: `http://127.0.0.1:${API_PORT}/empty/api/v1` },
  { mode: 'error', port: PORT_BASE + 3, api: `http://127.0.0.1:${API_PORT}/error/api/v1` },
  { mode: 'unreachable', port: PORT_BASE + 4, api: 'http://127.0.0.1:1/api/v1' }, // connection refused
];
// Next rewrites tsconfig.json "include" for a custom distDir; restore it afterwards so the repo stays clean.
const tsconfig = new URL('../tsconfig.json', import.meta.url);
const tsconfigOriginal = readFileSync(tsconfig, 'utf8');
// Async on purpose: the fixture API lives in this process and must keep answering while Next builds.
const run = (args, env) => new Promise((resolve) => spawn(process.execPath, args, { env, stdio: 'inherit' }).on('exit', (code) => resolve(code ?? 1)));
const children = [];
const fixture = await startFixtureApi(API_PORT);
const stop = () => { children.forEach((child) => child.kill()); fixture.close(); writeFileSync(tsconfig, tsconfigOriginal); };
process.on('exit', stop);

try {
  for (const { mode, api } of states) {
    const env = { ...process.env, NEXT_DIST_DIR: `.next-e2e-${mode}`, FANNAN_PUBLIC_API_URL: api };
    if (await run([next, 'build'], env) !== 0) throw new Error(`next build failed for ${mode}`);
  }
  for (const { mode, port, api } of states) {
    children.push(spawn(process.execPath, [next, 'start', '-p', String(port)], { env: { ...process.env, NEXT_DIST_DIR: `.next-e2e-${mode}`, FANNAN_PUBLIC_API_URL: api }, stdio: 'ignore' }));
  }
  // Wait until every server really answers (and warm both locales) instead of sleeping a fixed time.
  for (const { port } of states) for (const locale of ['ar', 'en']) {
    const url = `http://127.0.0.1:${port}/${locale}`;
    for (let attempt = 0; ; attempt++) {
      if (await fetch(url).then((r) => r.ok, () => false)) break;
      if (attempt > 60) throw new Error(`web server not ready: ${url}`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  const env = { ...process.env, ...Object.fromEntries(states.map(({ mode, port }) => [`WEB_${mode.toUpperCase()}`, `http://127.0.0.1:${port}`])) };
  process.exitCode = await run([playwright, 'test', ...process.argv.slice(2)], env);
} finally { stop(); }
