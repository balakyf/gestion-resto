import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { appForTest } from './helpers.js';

// the built screens: every screen's address serves the same index.html; hashed assets are cached for a year
describe('screens', () => {
  let app: FastifyInstance;
  const dir = mkdtempSync(path.join(tmpdir(), 'av-web-'));
  beforeAll(async () => {
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Au Village</title><div id="root"></div>');
    writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
    process.env.WEB_ROOT = dir;
    app = await appForTest();
  });
  afterAll(async () => { await app.close(); delete process.env.WEB_ROOT; rmSync(dir, { recursive: true, force: true }); });

  it('serves the app for each screen, never cached', async () => {
    for (const url of ['/', '/equipe', '/tablette', '/cuisine', '/bar?station=bar', '/caisse', '/manager', '/stock']) {
      const r = await app.inject({ url });
      expect(r.statusCode, url).toBe(200);
      expect(r.headers['content-type']).toMatch(/text\/html/);
      expect(r.body).toContain('id="root"');
      expect(r.headers['cache-control']).toBe('no-cache');
    }
  });

  it('caches hashed assets for a year', async () => {
    const r = await app.inject({ url: '/assets/index-abc123.js' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('leaves the API alone', async () => {
    const r = await app.inject({ url: '/api/state' });
    expect(r.statusCode).toBe(401);
    expect(r.headers['cache-control']).not.toBe('no-cache');
  });
});
