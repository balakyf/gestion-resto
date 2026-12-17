import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

let n = 0;
describe('mobile money, card and ardoises', () => {
  let app: FastifyInstance, cashier: string, manager: string;
  const openShift = async (float = 20000) => post(app, cashier, cs({ shift: { closed: false, float } }, { shift: (await state(app, cashier)).revs.shift ?? null }));
  /** sends table `tid` with one 7 500 F chicken and pays it */
  const pay = async (extra: Record<string, unknown>, tid = 'E1') => {
    await post(app, manager, cs({ ['order:' + tid]: order([line({ qty: 1, unit: 7500 })], { bill: { mode: 'print', at: 1 } }) }, { ['order:' + tid]: null }));
    // mobile money, card and tab carry the amount the cashier confirmed (here the 7 500 F bill)
    const b = { id: tid + '-p' + (++n), src: tid, w: 'kossi', status: 'paid', recv: 0, doc: 'ticket', lines: [], ...(extra.method && extra.method !== 'cash' ? { amount: 7500 } : {}), ...extra };
    const rev = (await state(app, cashier)).revs['order:' + tid];
    const r = await post(app, cashier, cs({ ['paid:' + b.id]: b }, { ['paid:' + b.id]: null, ['order:' + tid]: rev }, { del: ['order:' + tid] }));
    return { r, b };
  };
  const settle = (o: Record<string, unknown>) => { const id = 'tp' + (++n); return post(app, cashier, cs({ ['tabpay:' + id]: { method: 'cash', ...o } }, { ['tabpay:' + id]: null })).then(r => ({ r, id })); };
  const tabs = async () => (await app.inject({ method: 'GET', url: '/api/tabs', headers: { cookie: cashier } })).json().tabs;
  const close = async (counted: number) => {
    const s = await state(app, cashier);
    return post(app, cashier, cs({ shift: { ...s.data.shift, closed: true, counted } }, { shift: s.revs.shift }));
  };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('akossiwa', ['caisse'], ['tiroir']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    cashier = await login(app, 'akossiwa'); manager = await login(app, 'selom');
    await pool.query(`INSERT INTO entities(key, value, rev) VALUES ('client:lawson', '{"id":"lawson","name":"M. Lawson"}', 1)`);
    await openShift(20000);
  });
  afterAll(async () => { await pool.end(); });

  it('mobile money needs a reference, takes the exact amount and is not cash in the drawer', async () => {
    expect((await pay({ method: 'momo' })).r.json().error).toBe('Indiquez la référence de la transaction mobile money');
    expect((await pay({ method: 'momo', ref: 'TX0' })).r.json().error).toBe('Choisissez l’opérateur mobile money');
    expect((await pay({ method: 'momo', ref: 'TX0', op: 'Autre' })).r.json().error).toBe('Choisissez l’opérateur mobile money');
    const { r, b } = await pay({ method: 'momo', ref: ' TX-88421 ', op: 'Mixx by Yas', recv: 999999 });
    expect(r.statusCode).toBe(200);
    expect(r.json().assigned['paid:' + b.id]).toMatchObject({ method: 'momo', recv: 7500, change: 0 });
    const s = await state(app, cashier);
    expect(s.data.paid[0]).toMatchObject({ method: 'momo', ref: 'TX-88421', op: 'Mixx by Yas', total: 7500 });
    const c = await pay({ method: 'card', client: 'lawson' }, 'E2');
    expect((await pool.query(`SELECT record->>'client' AS c FROM payments WHERE id = $1`, [c.b.id])).rows[0].c).toBe('lawson');
    expect((await close(20000)).json().assigned.shift).toMatchObject({ expected: 20000, cashSales: 0, gap: 0, sales: { cash: 0, momo: 7500, card: 7500, tab: 0, nPaid: 2, nCancelled: 0 } });
  });

  it('a card payment can go without a reference', async () => {
    const { r } = await pay({ method: 'card' });
    expect(r.statusCode).toBe(200);
    expect((await pay({ method: 'cheque' }, 'E2')).r.json().error).toBe('Mode de paiement invalide');
  });

  it('a bill on a client’s tab is a sale with nothing received; the client is kept on the ticket', async () => {
    const { r, b } = await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    expect(r.statusCode).toBe(200);
    expect(r.json().assigned['paid:' + b.id]).toMatchObject({ method: 'tab', onTab: { id: 'client:lawson', name: 'M. Lawson', kind: 'client' }, recv: 0, change: 0 });
    const row = (await pool.query('SELECT cash, total, record FROM payments')).rows[0];
    expect(row).toMatchObject({ cash: 0, total: 7500 });
    expect(row.record.client).toBe('lawson');
    expect(await tabs()).toEqual([expect.objectContaining({ id: 'client:lawson', balance: 7500 })]);
  });

  it('a staff tab needs an active account', async () => {
    expect((await pay({ method: 'tab', onTab: { id: 'staff:kossi' } })).r.statusCode).toBe(200);
    await pool.query(`UPDATE staff SET status = 'suspended' WHERE id = 'kossi'`);
    expect((await pay({ method: 'tab', onTab: { id: 'staff:kossi' } }, 'E2')).r.statusCode).toBe(400);
  });

  it('a tab is settled in part or in full, never beyond what is owed; cash settlements count in the drawer', async () => {
    await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    const over = await settle({ tab: 'client:lawson', amount: 8000 });
    expect(over.r.json().error).toBe('L’ardoise de M. Lawson n’est que de 7 500 F');
    const part = await settle({ tab: 'client:lawson', amount: 5000 });
    expect(part.r.statusCode).toBe(200);
    expect(part.r.json().assigned['tabpay:' + part.id]).toMatchObject({ amount: 5000, method: 'cash', balance: 2500, name: 'M. Lawson' });
    expect((await settle({ tab: 'client:lawson', amount: 2500, method: 'momo' })).r.json().error).toBe('Indiquez la référence de la transaction mobile money');
    expect((await settle({ tab: 'client:lawson', amount: 2500, method: 'momo', ref: 'TX1', op: 'Moov Money' })).r.statusCode).toBe(200);
    expect((await settle({ tab: 'client:lawson', amount: 1 })).r.json().error).toBe('L’ardoise de M. Lawson est déjà soldée');
    const s = await state(app, cashier);
    expect(s.data.tabpays.map((t: any) => [t.amount, t.method])).toEqual([[5000, 'cash'], [2500, 'momo']]);
    expect((await close(25000)).json().assigned.shift).toMatchObject({ expected: 25000, tabCash: 5000, gap: 0 });
    const d = (await app.inject({ method: 'GET', url: '/api/tabs/client:lawson', headers: { cookie: cashier } })).json();
    expect(d.balance).toBe(0);
    expect(d.entries.map((e: any) => e.kind)).toEqual(['payment', 'payment', 'charge']);
  });

  it('settling a tab needs an open till; a waiter cannot see tabs', async () => {
    await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    await close(20000);
    expect((await settle({ tab: 'client:lawson', amount: 1000 })).r.json().error).toBe('Ouvrez la caisse avant d’encaisser');
    const waiter = await login(app, 'kossi');
    expect((await app.inject({ method: 'GET', url: '/api/tabs', headers: { cookie: waiter } })).statusCode).toBe(403);
  });

  it('cancelling a ticket that was on a tab takes it off the tab', async () => {
    const { b } = await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    const s = await state(app, cashier);
    const key = 'paid:' + b.id;
    const r = await post(app, manager, cs({ [key]: { ...s.data.paid[0], status: 'cancelled', cancelReason: 'Erreur' } }, { [key]: s.revs[key] }));
    expect(r.statusCode).toBe(200);
    expect((await tabs())[0].balance).toBe(0);
  });

  it('a non-cash payment is refused when the bill changed after the cashier confirmed the amount', async () => {
    expect((await pay({ method: 'card', amount: undefined })).r.json().error).toBe('Indiquez le montant confirmé avec le client');
    const changed = await pay({ method: 'card', amount: 7000 });
    expect(changed.r.json().error).toBe('L’addition a changé : elle est maintenant de 7 500 F. Vérifiez avec le client et encaissez à nouveau');
    const ok = await pay({ method: 'tab', onTab: { id: 'client:lawson' }, amount: 7500 }, 'E2');
    expect(ok.r.statusCode).toBe(200);
    expect((await pool.query('SELECT record FROM payments')).rows[0].record.amount).toBeUndefined();
  });

  it('a suspended staff member can still settle their tab', async () => {
    await pay({ method: 'tab', onTab: { id: 'staff:kossi' } });
    await pool.query(`UPDATE staff SET status = 'suspended' WHERE id = 'kossi'`);
    const r = await settle({ tab: 'staff:kossi', amount: 7500 });
    expect(r.r.statusCode).toBe(200);
    expect(r.r.json().assigned['tabpay:' + r.id]).toMatchObject({ balance: 0 });
  });

  it('two settlements in one send cannot pay more than is owed', async () => {
    await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    const r = await post(app, cashier, cs({ 'tabpay:x1': { method: 'cash', tab: 'client:lawson', amount: 5000 }, 'tabpay:x2': { method: 'cash', tab: 'client:lawson', amount: 5000 } }, { 'tabpay:x1': null, 'tabpay:x2': null }));
    expect(r.statusCode).toBe(400);
    expect((await tabs())[0].balance).toBe(7500);
  });

  it('a waiter receives no tab settlements', async () => {
    await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    await settle({ tab: 'client:lawson', amount: 1000 });
    const waiter = await login(app, 'kossi');
    expect((await state(app, waiter)).data.tabpays).toEqual([]);
  });

  it('a cancellation waits for a closing in progress', async () => {
    const { b } = await pay({ recv: 7500 });
    const s = await state(app, cashier);
    const key = 'paid:' + b.id;
    const hold = await pool.connect();
    try {
      await hold.query('BEGIN');
      await hold.query('SELECT id FROM shifts WHERE closed_at IS NULL FOR UPDATE'); // what a closing holds
      let done = false;
      const cancel = post(app, manager, cs({ [key]: { ...s.data.paid[0], status: 'cancelled', cancelReason: 'Erreur' } }, { [key]: s.revs[key] })).then(r => { done = true; return r; });
      await new Promise(r => setTimeout(r, 400));
      expect(done).toBe(false);
      await hold.query('COMMIT');
      expect((await cancel).statusCode).toBe(200);
    } finally { await hold.query('ROLLBACK').catch(() => {}); hold.release(); }
  });

  it('closing the till and settling a tab in the same send is refused', async () => {
    await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    const st = await state(app, cashier);
    const r = await post(app, cashier, cs({ shift: { ...st.data.shift, closed: true, counted: 21000 }, 'tabpay:z1': { method: 'cash', tab: 'client:lawson', amount: 1000 } }, { shift: st.revs.shift, 'tabpay:z1': null }));
    expect(r.json().error).toBe('Enregistrez le règlement d’ardoise avant de clôturer la caisse');
  });

  it('a client who still owes on their tab cannot be deleted', async () => {
    await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    const del = () => post(app, manager, cs({}, { 'client:lawson': 1 }, { del: ['client:lawson'] }));
    expect((await del()).json().error).toBe('Ce client doit encore 7 500 F sur son ardoise : réglez-la avant de le supprimer');
    // settled, the ticket could still be cancelled and give the client a credit: the account stays
    await settle({ tab: 'client:lawson', amount: 7500 });
    expect((await del()).json().error).toMatch(/^Ce client a des tickets passés sur son ardoise \(n° \d+…\) : il reste au répertoire/);
  });

  it('a client whose tab tickets were all cancelled can be deleted', async () => {
    const { b } = await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    const s = await state(app, cashier);
    const key = 'paid:' + b.id;
    expect((await post(app, manager, cs({ [key]: { ...s.data.paid[0], status: 'cancelled', cancelReason: 'Erreur' } }, { [key]: s.revs[key] }))).statusCode).toBe(200);
    expect((await post(app, manager, cs({}, { 'client:lawson': 1 }, { del: ['client:lawson'] }))).statusCode).toBe(200);
  });

  it('a bill cannot go on the tab of a client deleted in the same send', async () => {
    await post(app, manager, cs({ 'order:E1': order([line({ qty: 1, unit: 7500 })], { bill: { mode: 'print', at: 1 } }) }, { 'order:E1': null }));
    const rev = (await state(app, manager)).revs['order:E1'];
    const b = { id: 'E1-px', src: 'E1', w: 'kossi', status: 'paid', recv: 0, doc: 'ticket', lines: [], method: 'tab', onTab: { id: 'client:lawson' }, amount: 7500 };
    const r = await post(app, manager, cs({ 'paid:E1-px': b }, { 'paid:E1-px': null, 'order:E1': rev, 'client:lawson': 1 }, { del: ['order:E1', 'client:lawson'] }));
    expect(r.json().error).toBe('Ce client est supprimé dans le même envoi : son ardoise ne peut plus recevoir d’addition');
    expect(await tabs()).toEqual([]);
  });

  it('a cash settlement keeps no reference typed for another method', async () => {
    await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    const { r, id } = await settle({ tab: 'client:lawson', amount: 1000, ref: 'TX1' });
    expect(r.json().assigned['tabpay:' + id].ref).toBe('');
  });

  it('a waiter does not see tab settlements in the activity history', async () => {
    await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    await post(app, cashier, cs({ 'tabpay:e1': { method: 'cash', tab: 'client:lawson', amount: 1000 } }, { 'tabpay:e1': null }, { events: [{ kind: 'tabpay', text: 'Règlement d’ardoise · M. Lawson · 1 000 F · Espèces' }] }));
    const waiter = await login(app, 'kossi');
    expect((await state(app, waiter)).data.log.some((l: any) => /Règlement/.test(l.text))).toBe(false);
    expect((await state(app, cashier)).data.log.some((l: any) => /Règlement/.test(l.text))).toBe(true);
  });

  it('a waiter sees a ticket went on a tab, but not whose tab or which client', async () => {
    await pay({ method: 'tab', onTab: { id: 'client:lawson' } });
    await pool.query(`INSERT INTO activity_log(who, kind, text, tid) VALUES ('Akossiwa M.', 'tab', 'Ardoise · M. Lawson · Table E1 · 7 500 F', 'E1')`);
    const waiter = await login(app, 'kossi');
    const w = await state(app, waiter);
    expect(w.data.paid[0]).toMatchObject({ method: 'tab', onTab: { id: '', name: '', kind: 'client' } });
    expect(w.data.paid[0]).not.toHaveProperty('client');
    expect(JSON.stringify(w.data)).not.toContain('Lawson');
    expect(w.data.log.find((l: any) => l.kind === 'tab')).toMatchObject({ text: 'Addition mise sur une ardoise', tid: 'E1' });
    const c = await state(app, cashier);
    expect(c.data.paid[0]).toMatchObject({ onTab: { id: 'client:lawson', name: 'M. Lawson' }, client: 'lawson' });
  });

  it('closing the payroll waits for a charge or settlement in progress on a staff tab, even a first one', async () => {
    await pool.query(`UPDATE staff SET record = record || '{"base": 26000}'::jsonb WHERE id = 'kossi'`);
    // kossi has no tab entry yet: the lock held below is what a first charge takes
    const hold = await pool.connect();
    try {
      await hold.query('BEGIN');
      await hold.query(`SELECT pg_advisory_xact_lock(hashtext('av:tab:' || 'staff:kossi'))`); // what a settlement holds
      let done = false;
      const close = app.inject({ method: 'POST', url: '/api/team/pay/close', headers: { cookie: manager }, payload: { month: '2026-10', src: 'banque' } }).then(r => { done = true; return r; });
      await new Promise(r => setTimeout(r, 400));
      expect(done).toBe(false);
      await hold.query('COMMIT');
      expect((await close).statusCode).toBe(200);
    } finally { await hold.query('ROLLBACK').catch(() => {}); hold.release(); }
  });

  it('a staff member created while the payroll waits is left to the next payroll', async () => {
    await pool.query(`UPDATE staff SET record = record || '{"base": 26000}'::jsonb WHERE id = 'kossi'`);
    const hold = await pool.connect();
    try {
      await hold.query('BEGIN');
      await hold.query(`SELECT pg_advisory_xact_lock(hashtext('av:tab:' || 'staff:kossi'))`);
      const close = app.inject({ method: 'POST', url: '/api/team/pay/close', headers: { cookie: manager }, payload: { month: '2026-10', src: 'banque' } });
      await new Promise(r => setTimeout(r, 300));
      await mkStaff('ama', ['tablette']); // its tab was not locked by the payroll
      await pool.query(`UPDATE staff SET record = record || '{"base": 30000}'::jsonb WHERE id = 'ama'`);
      await hold.query('COMMIT');
      const r = await close;
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json().n).toBe(1);
    } finally { await hold.query('ROLLBACK').catch(() => {}); hold.release(); }
  });
});
