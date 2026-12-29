import { describe, expect, it } from 'vitest';
import { billTotal, unitFor, vatOf } from './money';
import { Store, diff, entities, setKey } from './store';
import { fmt, money } from './format';
import { layout } from './refs';
import { lineText, receipt } from './print';
import { ticketHtml } from './ticketPrint';
import { emptyState, type Line, type Order } from './types';
import { tickets } from '../screens/kitchen/Kitchen';
import { allBills, salesRows, salesSplit, totalOf, type Bill } from '../screens/cashier/bills';

const line = (o: Partial<Line>): Line => ({ uid: 'u' + Math.random(), id: 'x', name: 'X', qty: 1, unit: 1000, status: 'sent', detail: '', note: '', dest: 'cuisine', ...o });
const order = (lines: Line[], o: Partial<Order> = {}): Order => ({ w: 'kossi', g: 2, at: 1, ready: false, bill: null, lines, ...o });

describe('money', () => {
  it('bills sent lines, the delivery fee and the discount, never drafts or cancelled lines', () => {
    const o = order([line({ qty: 2, unit: 1500 }), line({ status: 'draft' }), line({ status: 'cancelled' })], { fee: 500, discount: { label: '10 %', amount: 300, reason: '', by: '' } });
    expect(billTotal(o)).toBe(3200);
  });
  it('VAT is 18 % included', () => { expect(vatOf(11800)).toBe(1800); });
  it('a size sets the price, add-ons add to it', () => {
    const it = { id: 'p', name: 'Poulet', cat: 'g', price: 4000, groups: [
      { label: 'Portion', variant: true, req: true, choices: [['Demi', 4000], ['Entier', 7500]] as [string, number][] },
      { label: 'Sup', multi: true, choices: [['Œuf', 300]] as [string, number][] }] };
    expect(unitFor(it, { 0: [1], 1: [0] })).toEqual({ unit: 7800, detail: 'Entier · Œuf', variant: 'Entier' });
    expect(unitFor({ ...it, groups: [it.groups[1]] }, { 0: [0] })).toEqual({ unit: 4300, detail: 'Œuf' });
  });
  it('formats amounts the French way', () => { expect(fmt(1234567)).toBe('1\u202f234\u202f567'); expect(money(500)).toBe('500 F'); });
});

describe('store records', () => {
  it('turns a change of the state into the records it touched', () => {
    const a = emptyState();
    a.orders.E1 = order([line({})]);
    const b = structuredClone(a);
    b.orders.E1.g = 4; b.orders.E2 = order([]); delete (b.orders as Record<string, Order>).E1;
    b.orders.E3 = order([]);
    const ch = diff(a, b);
    expect(Object.keys(ch.set).sort()).toEqual(['order:E2', 'order:E3']);
    expect(ch.del).toEqual(['order:E1']);
  });
  it('never keeps a password on screen', () => {
    const s = emptyState();
    setKey(s, 'staff:m1', { id: 'm1', user: 'afi.d', pw: 'secret-1234', pin: '1234' });
    expect(s.staff[0]).toEqual({ id: 'm1', user: 'afi.d' });
    expect(Object.keys(entities(s))).toContain('staff:m1');
  });
});

describe('store codes', () => {
  it('sends a new password to the server but keeps it neither on screen nor in the saved outbox', () => {
    const saved = new Map<string, string>(), sent: string[] = [];
    (globalThis as any).localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); }, removeItem: (k: string) => { saved.delete(k); } };
    (globalThis as any).fetch = (_u: string, o: { body: string }) => { sent.push(o.body); return new Promise(() => {}); };
    const me = { id: 'm1', name: 'Sélom A.', short: 'Sélom A.', ini: 'SA', access: ['admin'], perms: [] } as any;
    const store = new Store({ me, revs: {}, data: {} } as any);
    store.update(d => { d.staff = [{ id: 'm2', name: 'Afi D.', status: 'active', pw: 'bissap-gari-0042', pin: '4321' } as any]; });
    store.update(d => { d.settings = { name: 'Au Village' }; });
    expect(JSON.stringify(store.state.staff)).not.toContain('bissap');
    expect(sent[0]).toContain('bissap-gari-0042');
    const outbox = [...saved.values()].join('');
    expect(outbox).not.toContain('bissap');
    expect(outbox).toContain('Au Village');
  });
});

describe('store recovery', () => {
  const me = { id: 'm1', name: 'Sélom A.', short: 'Sélom A.', ini: 'SA', access: ['admin'], perms: [] } as any;
  const tick = () => new Promise(r => setTimeout(r, 0));
  it('drops codes left in an outbox saved by an older version, keeps the rest', () => {
    const old = [
      { id: 'a', user: 'm1', base: {}, events: [], ch: { set: { 'staff:m2': { id: 'm2', pw: 'bissap-gari-0042', pin: '4321' } }, del: [] } },
      { id: 'b', user: 'm9', base: {}, events: [], ch: { set: { 'staff:m3': { id: 'm3', pin: '1111' } }, del: [] } },
      { id: 'c', user: 'm1', base: {}, events: [], ch: { set: { settings: { name: 'Au Village' } }, del: [] } },
    ];
    const saved = new Map<string, string>([['av-outbox-v1', JSON.stringify(old)]]);
    (globalThis as any).localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); }, removeItem: (k: string) => { saved.delete(k); } };
    (globalThis as any).fetch = () => new Promise(() => {});
    const store = new Store({ me, revs: {}, data: {} } as any);
    expect(store.pending()).toBe(1);
    store.update(d => { d.settings = { name: 'Au Village 2' }; });
    const out = saved.get('av-outbox-v1') || '';
    expect(out).not.toContain('bissap');
    expect(out).not.toContain('1111');
    store.stop();
  });
  it('keeps a refused action while the fresh snapshot cannot be loaded', async () => {
    const saved = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); }, removeItem: (k: string) => { saved.delete(k); } };
    (globalThis as any).fetch = (u: string) => (u === '/api/changes'
      ? Promise.resolve({ status: 409, json: async () => ({ error: 'Données modifiées ailleurs' }) })
      : Promise.reject(new Error('offline')));
    const store = new Store({ me, revs: {}, data: {} } as any);
    let failed = false;
    store.update(d => { d.settings = { name: 'Au Village' }; }, { onError: () => { failed = true; } });
    for (let i = 0; i < 60; i++) await tick();
    expect(failed).toBe(false);
    expect(store.pending()).toBe(1);
    expect(saved.get('av-outbox-v1') || '').toContain('Au Village');
    store.stop();
  });
});

describe('kitchen tickets', () => {
  it('one ticket per round and station, with its step', () => {
    const s = emptyState();
    s.orders.E1 = order([
      line({ round: 'r1', status: 'prep' }), line({ round: 'r1', status: 'ready' }), line({ round: 'r1', dest: 'bar', status: 'sent' }),
      line({ round: 'r2', status: 'sent' }), line({ round: 'r3', status: 'draft' }), line({ round: 'r4', status: 'cancelled' }),
    ]);
    const k = tickets(s, 'cuisine');
    expect(k.map(t => [t.id, t.status])).toEqual([['E1|r1', 'prep'], ['E1|r2', 'new']]);
    expect(tickets(s, 'bar').map(t => t.status)).toEqual(['new']);
  });
  it('gives the price of each dish, and prints it for the kitchen only', () => {
    const s = emptyState();
    s.orders.E1 = order([line({ round: 'r1', name: 'Poulet', qty: 2, unit: 5500 }), line({ round: 'r1', name: 'Pils', unit: 1000, dest: 'bar' })]);
    const [k] = tickets(s, 'cuisine'), [b] = tickets(s, 'bar'), ctx = { zoneOf: () => '', waiterOf: () => '' };
    expect(k.lines[0].unit).toBe(5500);
    expect(ticketHtml(k, { ...ctx, station: 'cuisine' })).toContain(money(5500));
    expect(ticketHtml(b, { ...ctx, station: 'bar' })).not.toContain(money(1000));
  });
});

describe('cashier', () => {
  it('lists bills asked for, then this till’s tickets', () => {
    const s = emptyState();
    s.shift = { id: 2, float: 0, closed: false };
    s.orders.E1 = order([line({ unit: 2500 })], { bill: { mode: 'print', at: 5 } });
    s.orders.E2 = order([line({})]);
    const paid = { src: 'E3', w: null, lines: [], discount: null, status: 'paid' as const, paidAt: 9, recv: 0, total: 700, change: 0, doc: 'ticket' as const };
    s.paid = [{ ...paid, id: 'a', shiftId: 1 }, { ...paid, id: 'b', shiftId: 2 }];
    const bills = allBills(s, () => 'Esplanade');
    expect(bills.map(b => [b.id, b.status, totalOf(b)])).toEqual([['E1', 'pending', 2500], ['b', 'paid', 700]]);
  });
  it('closes with kitchen sales apart from bar sales, fees and discounts aside, cancelled tickets left out', () => {
    const l = (dest: 'cuisine' | 'bar', qty: number, unit: number, id = 'x') => ({ id, dest, name: 'X', qty, detail: '', unit });
    const bill = (o: Partial<Bill>): Bill => ({ id: 'a', src: 'E1', zone: '', w: null, g: 0, at: 1, mode: 'print', outdated: 0, status: 'paid', discount: null, lines: [], ...o });
    const s = salesSplit([
      bill({ lines: [l('cuisine', 2, 5000), l('bar', 3, 1000)], total: 12000 }),
      bill({ lines: [l('cuisine', 1, 4000), l('cuisine', 1, 500, 'fee')], total: 4500 }),
      bill({ lines: [l('bar', 1, 9000)], total: 9000, status: 'cancelled' }),
      bill({ lines: [l('bar', 1, 7000)], status: 'pending' }),
    ]);
    expect(s).toEqual({ cui: 14000, bar: 3000, fee: 500, disc: 1000, total: 16500 });
    expect(salesRows(s).map(r => r[0])).toEqual(['Ventes cuisine', 'Ventes bar', 'Frais de livraison', 'Remises']);
    expect(salesRows(salesSplit([])).map(r => r[0])).toEqual(['Ventes cuisine', 'Ventes bar']);
  });
  it('prints the restaurant, the ticket number, the waiter code, the cash and no VAT', () => {
    const r = receipt({ src: 'E1', w: 'k', lines: [{ name: 'Pils', qty: 2, detail: '', unit: 1000 }], discount: null, total: 2000, recv: 5000, change: 3000, ticket: 482913, doc: 'invoice', invName: 'Société L', cashier: 'Akossiwa M.', status: 'paid' },
      { name: 'Au Village', nif: 'NIF-1', website: ' restaurant-auvillage.com ' }, '427');
    expect(r).toMatchObject({ name: 'AU VILLAGE', site: 'restaurant-auvillage.com', doc: 'TICKET DE CAISSE', no: 'N° 482913', ids: 'NIF : NIF-1', table: 'Table E1', who: 'Serveur : 427', recv: fmt(5000), change: fmt(3000) });
    expect(JSON.stringify(r)).not.toContain('Akossiwa');
    expect(receipt({ src: 'A-001', w: null, lines: [], discount: null, total: 0, status: 'paid' }, {}, '').who).toBe('');
    expect(r).not.toHaveProperty('vat');
    expect(r.lines).toEqual([{ text: '2 Pils', total: fmt(2000) }]);
  });
  it('puts a dish and its sides on one line, without the size', () => {
    expect(lineText({ name: 'Poulet braisé', detail: 'Grand · Alloco · Piment', variant: 'Grand' })).toBe('Poulet braisé + Alloco + Piment');
    expect(lineText({ name: 'Poulet braisé', detail: 'Petit', variant: 'Petit' })).toBe('Poulet braisé');
    expect(lineText({ name: 'Riz', detail: 'Sauce arachide', variant: undefined })).toBe('Riz + Sauce arachide');
    expect(lineText({ name: 'Pils', detail: '' })).toBe('Pils');
  });
});

describe('floor plan', () => {
  it('places tables without a position on a free slot of their zone', () => {
    const f = layout({ zones: [{ id: 'z', name: 'Z' }], tables: [{ id: 'A', zone: 'z', seats: 2, x: 100 - 52, y: 96 - 52 }, { id: 'B', zone: 'z', seats: 4 }] });
    const [a, b] = f.tables;
    expect(a.x).toBe(48);
    expect(b.x).not.toBe(a.x);
  });
});

describe('cash moves', () => {
  it('only the moves of the current till count, cancelled ones never', async () => {
    const { tillMoves, movesSum } = await import('../screens/cashier/bills');
    const st = emptyState();
    st.shift = { id: 2, float: 10000, closed: false };
    st.moves = [
      { id: 'a', shiftId: 1, kind: 'out', reason: 'marche', label: '', amount: 9000, status: 'ok', at: 1 },
      { id: 'b', shiftId: 2, kind: 'out', reason: 'banque', label: '', amount: 5000, status: 'ok', at: 3 },
      { id: 'c', shiftId: 2, kind: 'in', reason: 'monnaie', label: '', amount: 2000, status: 'ok', at: 2 },
      { id: 'd', shiftId: 2, kind: 'out', reason: 'marche', label: '', amount: 700, status: 'cancelled', at: 4 },
      { id: 'e', kind: 'in', reason: 'retour', label: '', amount: 300, status: 'ok', at: 5 },
    ];
    const ms = tillMoves(st);
    expect(ms.map(m => m.id)).toEqual(['c', 'b', 'd', 'e']);
    expect(movesSum(ms)).toEqual({ in: 2300, out: 5000 });
  });
  it('a move travels as its own record', () => {
    const st = emptyState();
    setKey(st, 'move:x', { id: 'x', kind: 'in', reason: 'monnaie', label: '', amount: 1, status: 'ok' });
    expect(Object.keys(entities(st))).toContain('move:x');
    setKey(st, 'move:x', undefined);
    expect(st.moves).toEqual([]);
  });
});
