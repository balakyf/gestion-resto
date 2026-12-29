import { describe, expect, it } from 'vitest';
import { emptyState, type Line, type Order, type State } from './types';
import { approvalsOf, decisions, freshApprovals, approvalId, voidOrder } from './orderOps';

const line = (o: Partial<Line>): Line => ({ uid: 'u' + Math.random(), id: 'x', name: 'X', qty: 1, unit: 1000, status: 'sent', detail: '', note: '', dest: 'cuisine', ...o });
const order = (lines: Line[], o: Partial<Order> = {}): Order => ({ w: 'kossi', g: 2, at: 1, ready: false, bill: null, lines, ...o });
const st = (orders: Record<string, Order>): State => ({ ...emptyState(), orders });

describe('cancellation requests', () => {
  it('lists them oldest first, and rings only for new ones', () => {
    const d = st({ E1: order([line({ uid: 'b', status: 'cancelReq', reqAt: 20 }), line({ uid: 'c' })]), E2: order([line({ uid: 'a', status: 'cancelReq', reqAt: 10 })]) });
    const list = approvalsOf(d);
    expect(list.map(a => a.tid + a.l.uid)).toEqual(['E2a', 'E1b']);
    expect(freshApprovals(null, list)).toEqual([]);
    expect(freshApprovals(new Set([approvalId(list[0])]), list).map(a => a.l.uid)).toEqual(['b']);
  });
  it('a request made again after a refusal rings again', () => {
    const a = approvalsOf(st({ E1: order([line({ uid: 'a', status: 'cancelReq', reqAt: 1 })]) }));
    const b = approvalsOf(st({ E1: order([line({ uid: 'a', status: 'cancelReq', reqAt: 2 })]) }));
    expect(freshApprovals(new Set(a.map(approvalId)), b).length).toBe(1);
  });
  it('tells the waiter what was decided and by whom', () => {
    const before = order([line({ uid: 'a', name: 'Riz', status: 'cancelReq' }), line({ uid: 'b', name: 'Pils', qty: 2, status: 'cancelReq' }), line({ uid: 'c', status: 'cancelReq' })]);
    const after = order([{ ...before.lines[0], status: 'cancelled' }, { ...before.lines[1], status: 'prep' }, before.lines[2]], { mgrTill: true });
    expect(decisions(before, after)).toEqual(['Annulation acceptée par la caisse · 1 × Riz', 'Annulation refusée par la caisse · 2 × Pils']);
    expect(decisions(before, { ...after, mgrTill: undefined })[0]).toBe('Annulation acceptée par le manager · 1 × Riz');
  });
});

describe('cancelling a whole order', () => {
  const lines = () => [line({ uid: 'a', name: 'Riz', status: 'prep' }), line({ uid: 'b', name: 'Pils', dest: 'bar', status: 'served' }), line({ uid: 'c', status: 'draft' }), line({ uid: 'd', status: 'cancelled' })];
  it('frees the table and leaves a record of what was on it', () => {
    const d = st({ E1: order(lines()) });
    const ev = voidOrder('E1', ['a', 'b', 'c'], 'Erreur de saisie', 'Esi T.', true, 5)(d);
    expect(d.orders.E1).toBeUndefined();
    expect(d.inbox).toHaveLength(1);
    expect(d.inbox[0]).toMatchObject({ id: 'v5', kind: 'void', table: 'E1', to: 'kossi', status: 'done', by: 'Esi T.', till: true, title: 'Table E1' });
    expect(d.inbox[0].lines.map(l => [l.name, l.todo])).toEqual([['Riz', true], ['Pils', false]]);
    expect(ev && ev.text).toMatch(/^Commande annulée · Table E1 · 2.000 F · Erreur de saisie · 1 × Riz, 1 × Pils \(servi\)$/);
  });
  it('does nothing when a dish was added since the person confirmed', () => {
    const d = st({ E1: order([...lines(), line({ uid: 'new' })]) });
    expect(voidOrder('E1', ['a', 'b', 'c'], 'x', 'Esi T.', true, 5)(d)).toBeUndefined();
    expect(d.orders.E1).toBeDefined();
    expect(d.inbox).toEqual([]);
  });
  it('closes an order whose lines were all cancelled one by one', () => {
    const d = st({ E1: order([line({ status: 'cancelled' })]) });
    expect(voidOrder('E1', [], '', 'Esi T.', false, 5)(d)).toMatchObject({ text: 'Commande fermée sans article · Table E1' });
    expect(d.orders.E1).toBeUndefined();
  });
});
