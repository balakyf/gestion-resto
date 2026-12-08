import { describe, expect, it } from 'vitest';
import { emptyState, type Item, type Line, type Order, type State } from '../../lib/types';
import { tickets } from '../../lib/tickets';
import { ticketHtml } from '../../lib/ticketPrint';
import { addLine, makeLine, setLineTake } from './actions';

const it0: Item = { id: 'poulet', cat: 'plats', name: 'Poulet braisé', price: 4000, groups: [] } as unknown as Item;
const order = (lines: Line[], o: Partial<Order> = {}): Order => ({ w: 'ama', g: 2, at: 1, ready: false, bill: null, lines, ...o });
const st = (orders: Record<string, Order>): State => ({ ...emptyState(), orders });

describe('« à emporter » on a dish at a table', () => {
  it('is kept apart from the same dish eaten at the table', () => {
    const d = st({ E4: order([]) });
    addLine('E4', makeLine(it0, 'cuisine', 1, '', 4000, ''))(d);
    addLine('E4', makeLine(it0, 'cuisine', 1, '', 4000, '', undefined, true))(d);
    addLine('E4', makeLine(it0, 'cuisine', 1, '', 4000, '', undefined, true))(d);
    expect(d.orders.E4.lines.map(l => [l.qty, !!l.take])).toEqual([[1, false], [2, true]]);
  });

  it('is set and cleared on a draft only', () => {
    const a = makeLine(it0, 'cuisine', 1, '', 4000, ''), b = { ...makeLine(it0, 'cuisine', 1, '', 4000, ''), status: 'sent' as const };
    const d = st({ E4: order([a, b]) });
    setLineTake('E4', a.uid, true)(d);
    setLineTake('E4', b.uid, true)(d);
    expect(d.orders.E4.lines.map(l => !!l.take)).toEqual([true, false]);
    setLineTake('E4', a.uid, false)(d);
    expect('take' in d.orders.E4.lines[0]).toBe(false);
  });

  it('reaches the kitchen ticket and its printout', () => {
    const l = { ...makeLine(it0, 'cuisine', 1, '', 4000, '', undefined, true), status: 'sent' as const, round: 'r1' };
    const [t] = tickets(st({ E4: order([l]) }), 'cuisine');
    expect(t.lines[0].take).toBe(true);
    expect(ticketHtml(t, { station: 'cuisine', zoneOf: () => 'Terrasse', waiterOf: () => 'Ama' })).toContain('À EMPORTER');
  });
});
