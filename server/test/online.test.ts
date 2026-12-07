import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { inHours, onlineState } from '../src/online.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state } from './helpers.js';

const at = (iso: string) => new Date(iso);
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

describe('online orders', () => {
  afterAll(async () => { await pool.end(); });

  describe('opening hours', () => {
    it('default hours are 11:00 to 22:30 every day, in Lomé time', () => {
      expect(inHours(undefined, at('2026-12-07T10:59:00Z'))).toBe(false);
      expect(inHours(undefined, at('2026-12-07T11:00:00Z'))).toBe(true);
      expect(inHours(undefined, at('2026-12-07T22:29:00Z'))).toBe(true);
      expect(inHours(undefined, at('2026-12-07T22:30:00Z'))).toBe(false);
    });

    it('a closing time before the opening time closes after midnight', () => {
      const h = { from: '18:00', to: '02:00', days: ALL_DAYS };
      expect(inHours(h, at('2026-12-07T01:30:00Z'))).toBe(true);
      expect(inHours(h, at('2026-12-07T02:00:00Z'))).toBe(false);
      expect(inHours(h, at('2026-12-07T17:59:00Z'))).toBe(false);
      expect(inHours(h, at('2026-12-07T18:00:00Z'))).toBe(true);
    });

    it('a closed day of the week stays closed', () => {
      const h = { from: '11:00', to: '22:30', days: [1, 2, 3, 4, 5, 6] };
      expect(inHours(h, at('2026-12-06T12:00:00Z'))).toBe(false); // Sunday
      expect(inHours(h, at('2026-12-07T12:00:00Z'))).toBe(true); // Monday
    });
  });

  describe('pause switch', () => {
    let app: FastifyInstance;
    beforeEach(async () => {
      await resetDb();
      app = await appForTest();
      await mkStaff('kossi', ['tablette']);
      await mkStaff('ama', ['caisse']);
    });

    it('only the till or the back-office can pause online orders', async () => {
      const waiter = await login(app, 'kossi'), till = await login(app, 'ama');
      const pause = { online: { paused: true, by: 'x', at: 1 } };
      expect((await post(app, waiter, cs(pause, { online: null }))).statusCode).toBe(403);
      const r = await post(app, till, cs(pause, { online: null }));
      expect(r.statusCode, r.body).toBe(200);
      expect((await state(app, till)).data.online.paused).toBe(true);
    });

    it('ordering is open only inside the hours and when not paused', async () => {
      const till = await login(app, 'ama');
      const noon = at('2026-12-07T12:00:00Z');
      expect(await onlineState(noon)).toMatchObject({ open: true, reason: null });
      expect(await onlineState(at('2026-12-07T23:00:00Z'))).toMatchObject({ open: false, reason: 'hours' });
      await post(app, till, cs({ online: { paused: true, by: 'Ama', at: 1 } }, { online: null }));
      expect(await onlineState(noon)).toMatchObject({ open: false, reason: 'paused' });
      const s = await state(app, till);
      await post(app, till, cs({ online: { paused: false, by: 'Ama', at: 2 } }, { online: s.revs.online }));
      expect(await onlineState(noon)).toMatchObject({ open: true, reason: null });
    });
  });
});
