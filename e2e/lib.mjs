// End-to-end helpers: start the real server on a throwaway database and drive screens with Playwright.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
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
/** the server serves the built screens (client/dist): build them once if they are missing, or always with E2E_BUILD=1 */
let built = false;
function buildClient() {
  if (built) return;
  built = true;
  const client = path.join(root, 'client');
  if (!process.env.E2E_BUILD && existsSync(path.join(client, 'dist/index.html'))) return;
  if (!existsSync(path.join(client, 'node_modules'))) execFileSync('npm', ['ci'], { cwd: client, stdio: 'inherit' });
  execFileSync('npm', ['run', 'build'], { cwd: client, stdio: 'inherit' });
}
let proc = null;
export async function startServer() {
  buildClient();
  // E2E_BUILT=1 runs the compiled server (npm run build), as in production
  const cmd = process.env.E2E_BUILT ? ['node', [path.join(server, 'dist/src/index.js')]] : [tsx, [path.join(server, 'src/index.ts')]];
  proc = spawn(cmd[0], cmd[1], { env, cwd: server, stdio: ['ignore', 'pipe', 'pipe'] });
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
  if (p.exitCode !== null || p.signalCode !== null) return; // it already stopped (crashed)
  const done = new Promise(r => p.on('exit', r));
  p.kill('SIGTERM');
  await done;
}

/** A browser page watching for console errors and requests leaving the server. */
export async function screen(browser, url, viewport = { width: 1920, height: 1080 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.errors = []; page.external = [];
  // a 409 is a handled conflict: the store replays the edit on the latest server state
  page.on('console', m => { if (m.type() === 'error' && !/status of 409 \(Conflict\)/.test(m.text())) page.errors.push(m.text()); });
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

/** Signed-in API client (Playwright request context) for checking server state. */
export async function apiAs(browser, user, password = 'demo1234') {
  const ctx = await browser.newContext();
  const r = await ctx.request.post(BASE + '/api/auth/login', { data: { user, password } });
  if (!r.ok()) throw new Error('login ' + user + ' ' + r.status());
  return { ctx, state: async () => (await ctx.request.get(BASE + '/api/state')).json() };
}
export async function waitFor(fn, ms = 5000, what = 'condition') {
  const t = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout waiting for ' + what); await sleep(100); }
}
/** Tablet sign-in through its own login screen. */
export async function tabletLogin(browser, user, password = 'demo1234') {
  const page = await screen(browser, '/tablette', { width: 1280, height: 800 });
  await page.fill('input[placeholder="ex. kossi.a"]', user);
  await page.fill('input[type="password"]', password);
  await page.click('text=Se connecter');
  await page.waitForSelector('text=Verrouiller', { timeout: 15000 });
  // the page reloads after sign-in: wait for the signed-in screen and its live connection
  await page.waitForFunction(() => window.AVBus && window.AVBus.me(), null, { timeout: 15000 });
  page.errors.length = 0;
  return page;
}
