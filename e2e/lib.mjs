// End-to-end helpers: start the real server on a throwaway database and drive screens with Playwright.
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, '..');
const server = path.join(root, 'server');
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright')); }
export const { chromium } = pw;

export const DB = process.env.E2E_DATABASE_URL || 'postgres://postgres@127.0.0.1:5433/av_e2e';
export const PORT = Number(process.env.E2E_PORT || 3999);
export const BASE = `http://127.0.0.1:${PORT}`;

const env = { ...process.env, DATABASE_URL: DB, PORT: String(PORT), HOST: '127.0.0.1' };
const tsx = path.join(server, 'node_modules/.bin/tsx');

export function resetDb() {
  const admin = DB.replace(/\/[^/]+$/, '/postgres'), name = DB.split('/').pop();
  execFileSync('psql', [admin, '-q', '-c', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`, '-c', `CREATE DATABASE ${name}`], { stdio: 'pipe' });
}
export function cli(script, args = []) {
  return execFileSync(tsx, [path.join(server, 'src/cli', script), ...args], { env, cwd: server }).toString();
}
let proc = null;
export async function startServer() {
  proc = spawn(tsx, [path.join(server, 'src/index.ts')], { env, cwd: server, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stderr.on('data', d => process.stderr.write('[server] ' + d));
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}
export async function stopServer() {
  if (!proc) return;
  const p = proc; proc = null;
  const done = new Promise(r => p.on('exit', r));
  p.kill('SIGTERM');
  await done;
}

/** A browser page watching for console errors and requests leaving the server. */
export async function screen(browser, url, viewport = { width: 1920, height: 1080 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.errors = []; page.external = [];
  page.on('console', m => { if (m.type() === 'error') page.errors.push(m.text()); });
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('request', r => { if (!r.url().startsWith(BASE) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) page.external.push(r.url()); });
  await page.goto(BASE + url);
  return page;
}
export async function signIn(page, user, password) {
  await page.fill('#av-login-user', user);
  await page.fill('#av-login-pass', password);
  await page.click('#av-login-go');
}
let failures = 0;
export function check(cond, msg) {
  if (cond) console.log('  ✓ ' + msg); else { failures += 1; console.log('  ✗ ' + msg); }
}
export function finish() { if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); } console.log('\nall checks passed'); }
export const sleep = ms => new Promise(r => setTimeout(r, ms));
