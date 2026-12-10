import { describe, expect, it } from 'vitest';
import { emptyState, type EventReq, type Resa, type State } from '../../lib/types';
import { entities, setKey } from '../../lib/store';
import { REQ_REPEAT, confirmEvent, confirmResa, freshIds, refuseEvent, refuseResa, tableClashes, todayResas, waitingRequests, type Req } from './bookings';

const resa = (id: string, o: Partial<Resa> = {}): Resa => ({ id, day: '2026-12-08', at: '19:30', name: 'Afi', n: 4, tel: '90123456', table: '', note: '', status: 'request', createdAt: 5, ...o });
const ev = (id: string, o: Partial<EventReq> = {}): EventReq => ({ id, type: 'Anniversaire', day: '2027-01-15', space: 'Paillote', guests: 40, name: 'Kossi', tel: '91000000', notes: '', staffNote: '', status: 'request', createdAt: 5, ...o });
const st = (o: Partial<State>): State => ({ ...emptyState(), ...o });
const idOf = (x: Req) => (x.kind === 'resa' ? x.r.id : x.e.id);

describe('booking and event requests at the Caisse', () => {
  it('lists requests oldest first, bookings and events together', () => {
    const d = st({ resa: { a: resa('a', { createdAt: 2 }), b: resa('b', { status: 'upcoming', table: 'T1' }) }, events: { e: ev('e', { createdAt: 1 }), f: ev('f', { status: 'refused' }) } });
    expect(waitingRequests(d).map(idOf)).toEqual(['e', 'a']);
  });

  it('rings only for requests not seen before, and not on first load', () => {
    const list = waitingRequests(st({ resa: { a: resa('a', { createdAt: 2 }) }, events: { e: ev('e', { createdAt: 1 }) } }));
    expect(freshIds(null, list)).toEqual([]);
    expect(freshIds(new Set(['e']), list).map(idOf)).toEqual(['a']);
    expect(REQ_REPEAT).toBe(10 * 60000);
  });

  it('confirming a booking sets the table; twice does nothing', () => {
    const d = st({ resa: { a: resa('a') } });
    expect(confirmResa('a', 'T4')(d)).toEqual({ kind: 'resa', tid: 'T4', text: 'Réservation confirmée · Afi · 4 pers. · Table T4 · 2026-12-08 19:30' });
    expect(d.resa.a).toMatchObject({ status: 'upcoming', table: 'T4' });
    expect(confirmResa('a', 'T5')(d)).toBeUndefined();
    expect(d.resa.a.table).toBe('T4');
    expect(confirmResa('zz', 'T5')(d)).toBeUndefined();
  });

  it('refusing a booking keeps no table', () => {
    const d = st({ resa: { a: resa('a') } });
    expect(refuseResa('a')(d)).toEqual({ kind: 'resa', text: 'Réservation refusée · Afi' });
    expect(d.resa.a).toMatchObject({ status: 'refused', table: '' });
    expect(refuseResa('a')(d)).toBeUndefined();
  });

  it('confirming or refusing an event keeps what was agreed', () => {
    const d = st({ events: { e: ev('e'), f: ev('f') } });
    expect(confirmEvent('e', ' Devis 450 000 F ')(d)).toEqual({ kind: 'event', text: 'Événement confirmé · Anniversaire · Kossi' });
    expect(d.events.e).toMatchObject({ status: 'confirmed', staffNote: 'Devis 450 000 F' });
    expect(confirmEvent('e', 'autre')(d)).toBeUndefined();
    expect(refuseEvent('f', 'Complet ce jour-là')(d)).toEqual({ kind: 'event', text: 'Événement refusé · Anniversaire · Kossi' });
    expect(d.events.f).toMatchObject({ status: 'refused', staffNote: 'Complet ce jour-là' });
  });

  it('lists today’s confirmed bookings by time', () => {
    const d = st({ resa: {
      a: resa('a', { status: 'upcoming', table: 'T1', at: '20:00' }), b: resa('b', { status: 'seated', table: 'T2', at: '12:30' }),
      c: resa('c', { status: 'cancelled', table: 'T3' }), r: resa('r'), o: resa('o', { status: 'upcoming', table: 'T4', day: '2026-12-09' }),
    } });
    expect(todayResas(d, '2026-12-08').map(r => r.id)).toEqual(['b', 'a']);
  });

  it('a table booked within two hours shows as taken', () => {
    const d = st({ resa: {
      x: resa('x', { table: 'T4', at: '19:00', status: 'upcoming' }), y: resa('y', { table: 'T5', at: '21:30', status: 'upcoming' }),
      z: resa('z', { table: 'T6', at: '20:00', status: 'cancelled' }), w: resa('w', { table: 'T7', at: '22:31', status: 'upcoming' }),
      v: resa('v', { table: 'T8', at: '20:30', status: 'upcoming', day: '2026-12-09' }), a: resa('a', { table: 'T9', at: '20:30', status: 'upcoming' }),
    } });
    const c = tableClashes(d, '2026-12-08', '20:30', 'a');
    expect(Object.keys(c).sort()).toEqual(['T4', 'T5']);
    expect(c.T4.id).toBe('x');
  });

  it('event records travel like the other shared records', () => {
    const d = st({});
    setKey(d, 'event:e', ev('e'));
    expect(d.events.e.name).toBe('Kossi');
    expect(entities(d)['event:e']).toEqual(ev('e'));
    setKey(d, 'event:e', undefined);
    expect(d.events.e).toBeUndefined();
  });
});
