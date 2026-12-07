import { describe, expect, it } from 'vitest';
import { emptyState, type Alert, type Order, type State } from '../../lib/types';
import { alertForMe } from '../tablet/Tablet';
import { FEES, acceptWeb, deliveryInfo, markOut, refuseWeb, setPaused, unavailDone, unavailForTill, waitingWeb } from './online';

const cust = { name: 'Afi', tel: '90123456', addr: 'Bè Kpota', landmark: 'Pharmacie' };
const web = (id: string, o: Partial<Alert> = {}): Alert => ({
  id, kind: 'web', table: '', at: 1, status: 'new', cust, note: '',
  lines: [
    { id: 'poulet', name: 'Poulet braisé', qty: 1, unit: 7800, detail: 'Entier · Attiéké', variant: 'Entier', note: 'bien cuit', dest: 'cuisine' },
    { id: 'pils', name: 'Pils', qty: 2, unit: 1000, detail: 'Grand 65 cl', note: '', dest: 'bar' },
  ],
  ...o,
});
const st = (inbox: Alert[], orders: Record<string, Order> = {}): State => ({ ...emptyState(), inbox, orders });
const lOrders = (d: State) => Object.keys(d.orders).filter(k => k.startsWith('L-'));

describe('online orders at the till', () => {
  it('shares one list of delivery fees', () => {
    expect(FEES).toEqual([500, 1000, 1500, 2000]);
  });

  it('accepting makes one delivery order with the kept lines, sent to the kitchen', () => {
    const d = st([web('w1')]);
    const ev = acceptWeb('w1', 'ama', 'Ama', 1000, [1])(d);
    expect(ev).toEqual({ kind: 'web', tid: 'L-001', text: 'Commande en ligne acceptée · Livraison L-001' });
    const o = d.orders['L-001'];
    // the bill shows at once in « À encaisser »: the cashier is the waiter of this order
    expect(o).toMatchObject({ kind: 'deliv', w: 'ama', fee: 1000, web: 'w1', cust, bill: { mode: 'counter' } });
    expect(o.lines).toHaveLength(1);
    expect(o.lines[0]).toMatchObject({ uid: 'w1-0', id: 'poulet', name: 'Poulet braisé', qty: 1, unit: 7800, detail: 'Entier · Attiéké', variant: 'Entier', note: 'bien cuit', status: 'sent', dest: 'cuisine' });
    expect(o.lines[0].round).toMatch(/^r\d+$/);
    expect(typeof o.lines[0].sentAt).toBe('number');
    expect(d.inbox[0]).toMatchObject({ status: 'confirmed', by: 'Ama', order: 'L-001', fee: 1000, skip: [1] });
  });

  it('the accepted order keeps where to deliver, whom to call and the customer\'s note, for the till and the rider', () => {
    const d = st([web('w1', { note: 'appeler en arrivant' })]);
    acceptWeb('w1', 'ama', 'Ama', 1000, [])(d);
    expect(d.orders['L-001'].cust).toMatchObject({ ...cust, note: 'appeler en arrivant' });
    expect(deliveryInfo(d.orders['L-001'])).toEqual({ tel: '90123456', addr: 'Bè Kpota', landmark: 'Pharmacie', note: 'appeler en arrivant' });
    expect(deliveryInfo({ w: 'ama', g: 1, at: 1, ready: false, bill: null, lines: [], kind: 'deliv', cust: { name: 'X', tel: '1' } })).toBeNull();
  });

  it('accepting twice, or replayed, still makes one order', () => {
    const d = st([web('w1')]);
    acceptWeb('w1', 'ama', 'Ama', 1000, [])(d);
    expect(acceptWeb('w1', 'ama', 'Ama', 1500, [])(d)).toBeUndefined();
    expect(lOrders(d)).toEqual(['L-001']);
    expect(d.orders['L-001'].fee).toBe(1000);
    // the same change replayed on a state where the alert is still new but the order exists already
    const e = st([web('w1')], { 'L-001': { ...d.orders['L-001'] } });
    expect(acceptWeb('w1', 'ama', 'Ama', 1000, [])(e)).toBeUndefined();
    expect(lOrders(e)).toEqual(['L-001']);
  });

  it('takes the next free delivery number', () => {
    const d = st([web('w1')], { 'L-001': { w: 'kossi', g: 1, at: 1, ready: false, bill: null, lines: [], kind: 'deliv' } });
    acceptWeb('w1', 'ama', 'Ama', 500, [])(d);
    expect(d.orders['L-002'].web).toBe('w1');
  });

  it('leaving every line out does nothing', () => {
    const d = st([web('w1')]);
    expect(acceptWeb('w1', 'ama', 'Ama', 500, [0, 1])(d)).toBeUndefined();
    expect(lOrders(d)).toEqual([]);
    expect(d.inbox[0].status).toBe('new');
  });

  it('refusing marks the alert, but never one already accepted', () => {
    const d = st([web('w1'), web('w2', { status: 'confirmed', by: 'Ama' })]);
    expect(refuseWeb('w1', 'Ama')(d)).toMatchObject({ kind: 'web' });
    expect(d.inbox[0]).toMatchObject({ status: 'refused', by: 'Ama' });
    expect(refuseWeb('w2', 'Kofi')(d)).toBeUndefined();
    expect(d.inbox[1]).toMatchObject({ status: 'confirmed', by: 'Ama' });
  });

  it('"Parti en livraison" is set once, on online orders only', () => {
    const base = { w: 'ama', g: 1, at: 1, ready: false, bill: null, lines: [], kind: 'deliv' as const };
    const d = st([], { 'L-001': { ...base, web: 'w1' }, 'L-002': { ...base } });
    expect(markOut('L-001', 5)(d)).toMatchObject({ tid: 'L-001' });
    expect(d.orders['L-001'].out).toBe(5);
    markOut('L-001', 9)(d);
    expect(d.orders['L-001'].out).toBe(5);
    expect(markOut('L-002', 5)(d)).toBeUndefined();
    expect(d.orders['L-002'].out).toBeUndefined();
  });

  it('the pause switch names who used it', () => {
    const d = st([]);
    expect(setPaused(true, 'Ama')(d).text).toBe('Commandes en ligne en pause');
    expect(d.online).toMatchObject({ paused: true, by: 'Ama' });
    expect(setPaused(false, 'Ama')(d).text).toBe('Commandes en ligne ouvertes');
    expect(d.online!.paused).toBe(false);
  });

  it('lists the online orders waiting, oldest first', () => {
    const d = st([web('w2', { at: 20 }), web('w1', { at: 10 }), web('w3', { status: 'refused' }), { id: 'q1', kind: 'qr', table: 'E1', at: 1, status: 'new', lines: [] }]);
    expect(waitingWeb(d).map(x => x.id)).toEqual(['w1', 'w2']);
  });

  it('an item the kitchen marks unavailable on an online delivery reaches the till, until the customer is told', () => {
    const base = { w: 'ama', g: 1, at: 1, ready: false, bill: null, lines: [], kind: 'deliv' as const };
    const un = (id: string, table: string, to: string | null): Alert => ({ id, kind: 'unavail', table, to, at: 1, status: 'new', station: 'cuisine', lines: [{ id: 'riz', qty: 1, name: 'Riz gras' }] });
    const d = st([un('u1', 'L-001', 'ama'), un('u2', 'E1', 'kossi'), un('u3', 'L-002', 'kossi')], { 'L-001': { ...base, web: 'w1' }, 'L-002': { ...base, w: 'kossi' }, E1: { ...base, w: 'kossi', kind: undefined } });
    expect(unavailForTill(d).map(x => x.id)).toEqual(['u1']);
    expect(unavailDone('u1', 'Ama')(d)).toMatchObject({ kind: 'web', tid: 'L-001', text: 'Client prévenu · article indisponible · Livraison L-001' });
    expect(unavailForTill(d)).toEqual([]);
    expect(unavailDone('u1', 'Ama')(d)).toBeUndefined();
  });

  it('waiter tablets never get online orders', () => {
    expect(alertForMe(web('w1'), 'kossi', {})).toBe(false);
  });
});
