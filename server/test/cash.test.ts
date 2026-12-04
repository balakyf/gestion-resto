import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool, tx } from '../src/db.js';
import { addCashMove, cancelCashMove } from '../src/cash.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

let n = 0;
const mv = (o: Record<string, unknown>) => ({ kind: 'out', reason: 'marche', label: '', amount: 5000, ...o });

describe('cash moves during service', () => {
  let app: FastifyInstance, waiter: string, cashier: string, junior: string, manager: string;
  const openShift = async (float = 20000) => post(app, cashier, cs({ shift: { closed: false, float } }, { shift: (await state(app, cashier)).revs.shift ?? null }));
  const move = (o: Record<string, unknown>, who = cashier, extra: Record<string, unknown> = {}) => {
    const id = 'mv-t' + (++n);
    return post(app, who, cs({ ['move:' + id]: mv(o) }, { ['move:' + id]: null }, extra)).then(r => ({ r, id }));
  };
  const payE1 = async () => {
    await post(app, manager, cs({ 'order:E1': order([line({ qty: 1, unit: 7500 })], { bill: { mode: 'print', at: 1 } }) }, { 'order:E1': null }));
    const b = { id: 'E1-p' + (++n), src: 'E1', w: 'kossi', status: 'paid', recv: 10000, doc: 'ticket', lines: [] };
    return post(app, cashier, cs({ ['paid:' + b.id]: b }, { ['paid:' + b.id]: null, 'order:E1': 1 }, { del: ['order:E1'] }));
  };
  const close = async (counted: number) => {
    const s = await state(app, cashier);
    return post(app, cashier, cs({ shift: { ...s.data.shift, closed: true, counted } }, { shift: s.revs.shift }));
  };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('akossiwa', ['caisse'], ['tiroir']);
    await mkStaff('afi', ['caisse']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    waiter = await login(app, 'kossi'); cashier = await login(app, 'akossiwa'); junior = await login(app, 'afi'); manager = await login(app, 'selom');
  });
  afterAll(async () => { await pool.end(); });

  it('needs an open till', async () => {
    const { r } = await move({});
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('Ouvrez la caisse avant d’enregistrer un mouvement');
  });

  it('a withdrawal and a deposit change what the drawer should hold, and closing records them', async () => {
    await openShift(20000);
    expect((await payE1()).statusCode).toBe(200);
    const out = await move({ amount: 12000, reason: 'marche', label: 'Tomates, piment' });
    expect(out.r.statusCode).toBe(200);
    expect(out.r.json().assigned['move:' + out.id]).toMatchObject({ kind: 'out', amount: 12000, reason: 'marche', who: 'Akossiwa T.', status: 'ok' });
    expect((await move({ kind: 'in', reason: 'retour', amount: 1500 })).r.statusCode).toBe(200);
    const s = await state(app, cashier);
    expect(s.data.moves.map((m: any) => [m.kind, m.amount])).toEqual([['out', 12000], ['in', 1500]]);
    // 20 000 float + 7 500 cash sale − 12 000 market + 1 500 back from the market
    const c = await close(17000);
    expect(c.statusCode).toBe(200);
    expect(c.json().assigned.shift).toMatchObject({ expected: 17000, counted: 17000, gap: 0, cashSales: 7500, movesIn: 1500, movesOut: 12000 });
  });

  it('a withdrawal cannot take more than the drawer holds', async () => {
    await openShift(10000);
    const { r } = await move({ amount: 10001 });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('Le tiroir ne contient que 10 000 F : retrait impossible');
    expect((await move({ amount: 10000, reason: 'banque' })).r.statusCode).toBe(200);
  });

  it('checks the reason, the amount and the words an expense needs', async () => {
    await openShift();
    expect((await move({ reason: 'monnaie' })).r.json().error).toBe('Choisissez le motif du mouvement');
    expect((await move({ amount: 0 })).r.json().error).toBe('Montant invalide');
    expect((await move({ amount: 12.5 })).r.json().error).toBe('Montant invalide');
    expect((await move({ reason: 'depense' })).r.json().error).toBe('Précisez le motif du mouvement');
    expect((await move({ kind: 'x' })).r.json().error).toBe('Mouvement de caisse invalide');
  });

  it('a waiter cannot record a move', async () => {
    await openShift();
    expect((await move({}, waiter)).r.statusCode).toBe(403);
  });

  it('a cashier without « sortie de caisse » needs a password from someone who has it; a deposit needs none', async () => {
    await openShift();
    const a = await move({}, junior);
    expect(a.r.statusCode).toBe(403);
    expect(a.r.json().error).toBe('Mot de passe du manager requis pour une sortie de caisse');
    const b = await move({}, junior, { auth: { user: 'selom', password: 'wrong-pass' } });
    expect(b.r.statusCode).toBe(403);
    const c = await move({}, junior, { auth: { user: 'selom', password: 'secret123' } });
    expect(c.r.statusCode).toBe(200);
    expect(c.r.json().assigned['move:' + c.id]).toMatchObject({ who: 'Afi T.', approvedBy: 'Selom T.' });
    expect((await move({ kind: 'in', reason: 'monnaie' }, junior)).r.statusCode).toBe(200);
  });

  it('a move is never edited or deleted; the manager cancels it with a reason and it leaves the expected amount', async () => {
    await openShift(20000);
    const { id } = await move({ amount: 5000 });
    let s = await state(app, cashier);
    const key = 'move:' + id, m = s.data.moves[0];
    expect((await post(app, cashier, cs({ [key]: { ...m, amount: 1 } }, { [key]: s.revs[key] }))).statusCode).toBe(403);
    expect((await post(app, manager, cs({}, { [key]: s.revs[key] }, { del: [key] }))).statusCode).toBe(403);
    expect((await post(app, cashier, cs({ [key]: { ...m, status: 'cancelled', cancelReason: 'erreur' } }, { [key]: s.revs[key] }))).statusCode).toBe(403);
    expect((await post(app, manager, cs({ [key]: { ...m, status: 'cancelled' } }, { [key]: s.revs[key] }))).json().error).toBe('Indiquez le motif de l’annulation');
    const ok = await post(app, cashier, cs({ [key]: { ...m, status: 'cancelled', cancelReason: 'Saisie en double' } }, { [key]: s.revs[key] }, { auth: { user: 'selom', password: 'secret123' } }));
    expect(ok.statusCode).toBe(200);
    s = await state(app, cashier);
    expect(s.data.moves[0]).toMatchObject({ status: 'cancelled', cancelReason: 'Saisie en double', cancelledBy: 'Selom T.' });
    expect((await close(20000)).json().assigned.shift).toMatchObject({ expected: 20000, gap: 0, movesOut: 0 });
  });

  it('a move of a closed till cannot be cancelled', async () => {
    await openShift(20000);
    const { id } = await move({ amount: 5000 });
    const s = await state(app, cashier);
    await close(15000);
    const key = 'move:' + id;
    const r = await post(app, manager, cs({ [key]: { ...s.data.moves[0], status: 'cancelled', cancelReason: 'x' } }, { [key]: s.revs[key] }));
    expect(r.statusCode).toBe(400);
    expect((await openShift(0)).statusCode).toBe(200);
    const r2 = await post(app, manager, cs({ [key]: { ...s.data.moves[0], status: 'cancelled', cancelReason: 'x' } }, { [key]: s.revs[key] }));
    expect(r2.statusCode).toBe(400);
  });

  it('the snapshot lists only the moves of the current till', async () => {
    await openShift(20000);
    await move({ amount: 5000 });
    await close(15000);
    expect((await openShift(0)).statusCode).toBe(200);
    expect((await state(app, cashier)).data.moves).toEqual([]);
  });

  it('an expense paid from the till goes through addCashMove and is cancelled only with the expense', async () => {
    await openShift(20000);
    const u = { id: 'selom', user: 'selom', name: 'Selom Test', short: 'Selom T.', ini: 'ST', role: '', access: ALL_ACCESS, perms: ALL_PERMS };
    const added = await tx(c => addCashMove(c, u, { kind: 'out', reason: 'depense', label: 'Gaz', amount: 8000, expenseId: 'e1' }));
    expect(added).toMatchObject({ key: 'move:exp-e1', value: { amount: 8000, expenseId: 'e1', who: 'Selom T.' } });
    const s = await state(app, cashier);
    const key = 'move:exp-e1';
    const r = await post(app, manager, cs({ [key]: { ...s.data.moves[0], status: 'cancelled', cancelReason: 'x' } }, { [key]: s.revs[key] }));
    expect(r.json().error).toBe('Ce retrait paie une dépense : annulez la dépense depuis le back-office');
    expect((await post(app, cashier, cs({ 'move:x1': mv({ reason: 'depense', label: 'x', expenseId: 'e2' }) }, { 'move:x1': null }))).statusCode).toBe(403);
    await tx(c => cancelCashMove(c, 'exp-e1', u, 'Dépense annulée'));
    expect((await close(20000)).json().assigned.shift).toMatchObject({ expected: 20000 });
  });
});
