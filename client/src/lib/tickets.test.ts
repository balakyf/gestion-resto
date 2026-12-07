import { describe, expect, it } from 'vitest';
import { emptyState, type Line, type Order, type State } from './types';
import { kindOf, tickets } from './tickets';

const line = (o: Partial<Line> = {}): Line => ({ uid: 'u' + Math.random(), id: 'x', name: 'X', qty: 1, unit: 1000, status: 'sent', detail: '', note: '', dest: 'cuisine', round: 'r1', sentAt: 1, ...o });
const order = (o: Partial<Order>): Order => ({ w: 'ama', g: 1, at: 1, ready: false, bill: null, lines: [line()], ...o });
const st = (orders: Record<string, Order>): State => ({ ...emptyState(), orders });

describe('kitchen ticket labels', () => {
  it('a delivery ticket says « Livraison » with the customer, a takeaway « À emporter »', () => {
    const ts = tickets(st({ 'L-001': order({ kind: 'deliv', cust: { name: 'Afi' } }), 'A-001': order({ kind: 'take', cust: { name: 'Kofi' } }), E1: order({}) }), 'cuisine');
    const by = (tid: string) => ts.find(t => t.tid === tid)!;
    expect(kindOf(by('L-001'), '')).toBe('Livraison · Afi');
    expect(kindOf(by('A-001'), '')).toBe('À emporter · Kofi');
    expect(kindOf(by('E1'), 'Terrasse')).toBe('Terrasse');
    expect(by('L-001').take).toBe(true);
  });
});
