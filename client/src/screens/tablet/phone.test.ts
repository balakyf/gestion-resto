import { describe, expect, it } from 'vitest';
import { emptyState, type Line, type Order, type State } from '../../lib/types';
import { dropUnsent, sendToTill } from './actions';

const line = (o: Partial<Line>): Line => ({ uid: 'u' + Math.random(), id: 'x', name: 'X', qty: 1, unit: 1000, status: 'draft', detail: '', note: '', dest: 'cuisine', ...o });
const order = (lines: Line[], o: Partial<Order> = {}): Order => ({ w: 'ama', g: 1, at: 1, ready: false, bill: null, lines, kind: 'deliv', ...o });
const st = (orders: Record<string, Order>): State => ({ ...emptyState(), orders });

describe('a phone order taken on the kitchen screen', () => {
  it('is sent to its station and waits at the till, with no waiter', () => {
    const d = st({ 'L-001': order([line({ uid: 'a' }), line({ uid: 'b', dest: 'bar' })]) });
    expect(sendToTill('L-001', ['a', 'b'], 'Livraison L-001')(d)).toMatchObject({ kind: 'send' });
    const o = d.orders['L-001'];
    expect(o.lines.map(l => l.status)).toEqual(['sent', 'sent']);
    expect(o.bill).toMatchObject({ mode: 'counter' });
    expect(o.bill!.outdated).toBeUndefined();
    // a second round keeps the counter mark as it is
    o.lines.push(line({ uid: 'c' }));
    const at = o.bill!.at;
    sendToTill('L-001', ['c'], 'Livraison L-001')(d);
    expect(o.bill).toEqual({ mode: 'counter', at });
  });

  it('nothing to send: no counter mark', () => {
    const d = st({ 'A-001': order([], { kind: 'take' }) });
    expect(sendToTill('A-001', [], 'x')(d)).toBeUndefined();
    expect(d.orders['A-001'].bill).toBeNull();
  });

  it('left before sending: gone; once sent, or someone else’s: kept', () => {
    const d = st({ 'L-001': order([line({})]), 'L-002': order([line({ status: 'sent' })]), 'L-003': order([line({})], { w: 'kossi' }) });
    for (const id of ['L-001', 'L-002', 'L-003']) dropUnsent(id, 'ama')(d);
    expect(Object.keys(d.orders)).toEqual(['L-002', 'L-003']);
  });
});
