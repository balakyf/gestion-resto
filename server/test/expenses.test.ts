import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, ALL_ACCESS, ALL_PERMS } from './helpers.js';

// a 1×1 JPEG
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

describe('expenses', () => {
  let app: FastifyInstance, manager: string, cashier: string;
  let n = 0;
  const call = (cookie: string, url: string, payload?: unknown) =>
    app.inject({ method: payload === undefined ? 'GET' : 'POST', url, headers: { cookie }, ...(payload === undefined ? {} : { payload: payload as object }) });
  const add = (b: Record<string, unknown> = {}, who = manager) => call(who, '/api/expenses', { id: 'exp-test-' + ++n, amount: 38500, label: 'Marché · légumes', cat: 'achats', src: 'banque', day: '2026-12-02', ...b });

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    await mkStaff('akossiwa', ['caisse'], ['tiroir', 'rapports']);
    manager = await login(app, 'selom'); cashier = await login(app, 'akossiwa');
  });
  afterAll(async () => { await pool.end(); });

  it('records an expense with who entered it, once even when sent twice', async () => {
    const r = await add({ id: 'exp-retry-1' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().expense).toMatchObject({ id: 'exp-retry-1', day: '2026-12-02', cat: 'achats', label: 'Marché · légumes', amount: 38500, src: 'banque', who: 'Selom T.', status: 'ok', photo: false });
    const again = await add({ id: 'exp-retry-1', amount: 99 });
    expect(again.json().expense.amount).toBe(38500);
    const list = (await call(manager, '/api/expenses?from=2026-12-01&to=2026-12-31')).json();
    expect(list.expenses).toHaveLength(1);
    expect(list.cats.map((c: string[]) => c[0])).toContain('fournisseurs');
    const log = await pool.query(`SELECT kind, text FROM activity_log`);
    expect(log.rows).toEqual([{ kind: 'depense', text: 'Dépense · Marché · légumes · 38 500 F · payée par la banque' }]);
  });

  it('checks the amount, label, category, source and date', async () => {
    expect((await add({ amount: 0 })).json().error).toBe('Indiquez le montant.');
    expect((await add({ label: '  ' })).json().error).toBe('Indiquez à quoi correspond la dépense.');
    expect((await add({ cat: 'vacances' })).json().error).toBe('Choisissez une catégorie.');
    expect((await add({ src: 'poche' })).statusCode).toBe(400);
    expect((await add({ day: '2999-01-01' })).json().error).toBe('La date de la dépense est dans le futur.');
    expect((await add({ photo: 'data:text/html;base64,PGI+' })).statusCode).toBe(400);
    expect((await add({ id: 'x' })).statusCode).toBe(400);
  });

  it('keeps the photo of the receipt and serves it to the back-office only', async () => {
    const r = await add({ photo: JPEG });
    const id = r.json().expense.id;
    expect(r.json().expense.photo).toBe(true);
    const img = await call(manager, '/api/expenses/' + id + '/photo');
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.rawPayload.subarray(0, 2).toString('hex')).toBe('ffd8');
    expect((await call(cashier, '/api/expenses/' + id + '/photo')).statusCode).toBe(403);
    expect((await call(cashier, '/api/expenses')).statusCode).toBe(403);
    expect((await add({}, cashier)).statusCode).toBe(403);
  });

  it('cancels with a reason, and a cancelled expense leaves the profit and loss statement', async () => {
    const a = (await add({ amount: 18000, cat: 'energie', label: 'Gaz butane' })).json().expense;
    await add({ amount: 186000, cat: 'factures', label: 'CEET électricité' });
    await add({ amount: 5000, cat: 'energie', label: 'Charbon', day: '2026-11-30' }); // outside the range
    let rep = (await call(manager, '/api/reports?from=2026-12-01&to=2026-12-31')).json();
    expect(rep.expenses).toEqual({ energie: 18000, factures: 186000 });
    expect((await call(manager, '/api/expenses/' + a.id + '/cancel', {})).json().error).toBe('Indiquez le motif de l’annulation.');
    const c = await call(manager, '/api/expenses/' + a.id + '/cancel', { reason: 'Saisie en double' });
    expect(c.json().expense).toMatchObject({ status: 'cancelled', cancelReason: 'Saisie en double', cancelledBy: 'Selom T.' });
    rep = (await call(manager, '/api/reports?from=2026-12-01&to=2026-12-31')).json();
    expect(rep.expenses).toEqual({ factures: 186000 });
  });
});
