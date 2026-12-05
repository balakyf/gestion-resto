import { describe, expect, it } from 'vitest';
import { emptyState, type Line, type Order, type State } from '../../lib/types';
import { handOver, moveLines, moveTable, splitId, type MoveResult } from './actions';
import { partsOf } from './Split';

const line = (o: Partial<Line>): Line => ({ uid: 'u' + Math.random(), id: 'x', name: 'X', qty: 1, unit: 1000, status: 'sent', detail: '', note: '', dest: 'cuisine', ...o });
const order = (lines: Line[], o: Partial<Order> = {}): Order => ({ w: 'kossi', g: 2, at: 1, ready: false, bill: null, lines, ...o });
const st = (orders: Record<string, Order>): State => ({ ...emptyState(), orders });

describe('splitting and moving bills on the tablet', () => {
  it('part of a line goes to a new bill E4-B, under a part id the server can trace', () => {
    const d = st({ E4: order([line({ uid: 'a', qty: 3 }), line({ uid: 'b' }), line({ uid: 'c', status: 'draft' })], { bill: { mode: 'print', at: 1 } }) });
    const out: { r: MoveResult } = { r: null };
    moveLines('E4', { a: 1, b: 1, c: 1 }, null, 'kossi', out)(d);
    expect(out.r).toEqual({ to: 'E4-B', n: 2 });
    expect(d.orders.E4.lines.map(l => [l.uid, l.qty])).toEqual([['a', 2], ['c', 1]]);
    expect(d.orders['E4-B'].lines.map(l => l.uid.split('~')[0] + ':' + l.qty)).toEqual(['a:1', 'b:1']);
    expect(d.orders['E4-B'].lines[0].uid).toMatch(/^a~/);
    expect(d.orders.E4.bill).toBeNull();
    expect(splitId(d, 'E4')).toBe('E4-C');
    expect(splitId(d, 'E4-B')).toBe('E4-C');
  });
  it('never moves into a colleague’s table; moving everything closes the table', () => {
    const d = st({ E1: order([line({ uid: 'a' })]), E2: order([], { w: 'afi' }), E3: order([]) });
    const out: { r: MoveResult } = { r: null };
    moveLines('E1', { a: 1 }, 'E2', 'kossi', out)(d);
    expect(out.r).toBeNull();
    moveLines('E1', { a: 1 }, 'E3', 'kossi', out)(d);
    expect(out.r).toEqual({ to: 'E3', n: 1 });
    expect(d.orders.E1).toBeUndefined();
  });
  it('a whole table moves to a free table, or merges into another of the waiter’s tables', () => {
    const d = st({ E1: order([line({ uid: 'a' })], { g: 3 }), E2: order([line({ uid: 'b' })]) });
    const out: { r: MoveResult } = { r: null };
    moveTable('E1', 'E9', 'kossi', out)(d);
    expect(d.orders.E9.movedFrom).toBe('E1');
    moveTable('E9', 'E2', 'kossi', out)(d);
    expect(Object.keys(d.orders)).toEqual(['E2']);
    expect(d.orders.E2.g).toBe(5);
    expect(d.orders.E2.lines.map(l => l.uid)).toEqual(['b', 'a']);
  });
  it('hands over only this waiter’s tables', () => {
    const d = st({ E1: order([]), E2: order([], { w: 'afi' }) });
    handOver(['E1', 'E2'], 'yawa', 'kossi', 'Yawa K.')(d);
    expect(d.orders.E1.w).toBe('yawa');
    expect(d.orders.E1.passBy).toBe('kossi');
    expect(d.orders.E2.w).toBe('afi');
  });
  it('equal parts round to 25 F and add up to the total', () => {
    expect(partsOf(25000, 3)).toEqual([8350, 8350, 8300]);
    for (const [t, n] of [[7, 3], [1000, 7], [12345, 4]]) expect(partsOf(t, n).reduce((a, b) => a + b, 0)).toBe(t);
  });
});

describe('reservations on the tablet', () => {
  it('days are local dates; the earliest booking still to come shows on its table', async () => {
    const { dayKey, resaToday, setResaStatus } = await import('./actions');
    const now = new Date(2026, 11, 31, 23, 30).getTime();
    expect(dayKey(0, now)).toBe('2026-12-31');
    expect(dayKey(1, now)).toBe('2027-01-01');
    const base = { n: 2, tel: '90', note: '', name: 'X', table: 'E1', day: '2026-12-31' };
    const d = st({});
    d.resa = { a: { ...base, id: 'a', at: '20:00', status: 'upcoming' }, b: { ...base, id: 'b', at: '12:00', status: 'cancelled' }, c: { ...base, id: 'c', at: '19:00', status: 'upcoming' }, e: { ...base, id: 'e', at: '09:00', status: 'upcoming', day: '2027-01-01' } };
    expect(resaToday(d, 'E1', now)?.id).toBe('c');
    setResaStatus('c', 'seated')(d);
    expect(resaToday(d, 'E1', now)?.id).toBe('a');
  });
});
