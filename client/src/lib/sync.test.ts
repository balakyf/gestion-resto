// The rare sync cases: two tabs sharing one outbox, restored edits chained on an earlier one, a takeaway number
// taken by another tablet while offline, and a quantity edit on a draft line merged into another one.
import { describe, expect, it } from 'vitest';
import { Store } from './store';
import { emptyState, type Line, type State } from './types';
import { addLine, bumpLine, createTakeaway, removeLine } from '../screens/tablet/actions';

const me = { id: 'w1', name: 'Kossi A.', short: 'Kossi A.', ini: 'KA', access: ['tablette'], perms: [] } as any;
const tick = () => new Promise(r => setTimeout(r, 0));
const OUTBOX = 'av-outbox-v1';

function fakeStorage(init: Record<string, string> = {}) {
  const saved = new Map<string, string>(Object.entries(init));
  (globalThis as any).localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); }, removeItem: (k: string) => { saved.delete(k); } };
  return saved;
}
const outbox = (saved: Map<string, string>) => JSON.parse(saved.get(OUTBOX) || '[]') as { id: string; ch: { set: Record<string, unknown> } }[];

describe('outbox shared by two tabs', () => {
  it('a tab never erases the unsent actions of another tab', () => {
    const saved = fakeStorage();
    (globalThis as any).fetch = () => new Promise(() => {}); // offline: nothing is ever answered
    const a = new Store({ me, revs: {}, data: {} } as any);
    const b = new Store({ me, revs: {}, data: {} } as any);
    a.update(d => { d.settings = { name: 'Tab A' }; });
    b.update(d => { d.settings = { ...d.settings, phone: '90 00 00 00' }; });
    b.update(d => { d.inbox.push({ id: 'x1', kind: 'call', table: 'E1', at: 1, status: 'new', lines: [] }); });
    const ids = outbox(saved).map(q => Object.keys(q.ch.set)[0]);
    expect(ids).toEqual(['settings', 'settings', 'alert:x1']);
    expect(saved.get(OUTBOX)).toContain('Tab A');
    // tab A reloads: its action (and tab B's, same person) come back
    const a2 = new Store({ me, revs: {}, data: {} } as any);
    expect(a2.pending()).toBe(3);
    a.stop(); b.stop(); a2.stop();
  });

  it('removes only what it settled', async () => {
    const saved = fakeStorage();
    let answer: ((v: unknown) => void) | null = null;
    (globalThis as any).fetch = (u: string) => (u === '/api/changes' ? new Promise(r => { answer = r; }) : new Promise(() => {}));
    const a = new Store({ me, revs: {}, data: {} } as any);
    a.update(d => { d.settings = { name: 'A' }; });
    // another tab writes its own action meanwhile
    const other = outbox(saved).concat([{ id: 'other-1', user: 'w1', base: {}, events: [], ch: { set: { 'alert:z': { id: 'z' } }, del: [] } } as any]);
    saved.set(OUTBOX, JSON.stringify(other));
    answer!({ status: 200, json: async () => ({ revs: { settings: 4 }, assigned: {} }) });
    for (let i = 0; i < 20; i++) await tick();
    expect(outbox(saved).map(q => q.id)).toEqual(['other-1']);
    a.stop();
  });
});

describe('restored edits chained on an earlier one', () => {
  const ord = (n: number) => ({ w: 'w1', g: 2, at: 1, ready: false, bill: null, lines: [], n });
  const restored = (second: Record<string, unknown> = {}) => JSON.stringify([
    { id: 'q1', user: 'w1', base: { 'order:E1': 5 }, events: [], ch: { set: { 'order:E1': ord(1) }, del: [] } },
    { id: 'q2', user: 'w1', base: { 'order:E1': 'chain' }, events: [], ch: { set: { 'order:E1': ord(2) }, del: [] }, ...second },
  ]);

  it('is sent with the revision its predecessor produced', async () => {
    fakeStorage({ [OUTBOX]: restored() });
    const sent: any[] = [];
    (globalThis as any).fetch = (u: string, o: any) => {
      if (u !== '/api/changes') return new Promise(() => {});
      const body = JSON.parse(o.body); sent.push(body);
      return Promise.resolve({ status: 200, json: async () => ({ revs: { 'order:E1': body.id === 'q1' ? 9 : 12 }, assigned: {} }) });
    };
    // the page loaded a snapshot in which another screen already changed the table (rev 11)
    const s = new Store({ me, revs: { 'order:E1': 11 }, data: {} } as any);
    void (s as any).pump();
    for (let i = 0; i < 30; i++) await tick();
    expect(sent.map(b => [b.id, b.base['order:E1']])).toEqual([['q1', 5], ['q2', 9]]);
    s.stop();
  });

  it('is dropped, never sent, when its predecessor was refused', async () => {
    const saved = fakeStorage({ [OUTBOX]: restored() });
    const sent: string[] = [];
    let errors = 0;
    (globalThis as any).fetch = (u: string, o: any) => {
      if (u === '/api/state') return Promise.resolve({ ok: true, status: 200, json: async () => ({ me, revs: { 'order:E1': 11 }, data: { orders: { E1: ord(0) } } }) });
      sent.push(JSON.parse(o.body).id);
      return Promise.resolve({ status: 409, json: async () => ({ error: 'Données modifiées ailleurs' }) });
    };
    const s = new Store({ me, revs: { 'order:E1': 11 }, data: {} } as any);
    void (s as any).pump();
    s.toast = (_m, err) => { if (err) errors += 1; };
    for (let i = 0; i < 40; i++) await tick();
    expect(sent).toEqual(['q1']);
    expect(s.pending()).toBe(0);
    expect(errors).toBeGreaterThan(0);
    expect(outbox(saved)).toEqual([]);
    s.stop();
  });

  it('is dropped when the action it was chained on is no longer saved', async () => {
    fakeStorage({ [OUTBOX]: JSON.stringify([JSON.parse(restored())[1]]) });
    const sent: string[] = [];
    (globalThis as any).fetch = (u: string, o: any) => { if (u === '/api/changes') sent.push(JSON.parse(o.body).id); return new Promise(() => {}); };
    const s = new Store({ me, revs: { 'order:E1': 11 }, data: {} } as any);
    void (s as any).pump();
    for (let i = 0; i < 20; i++) await tick();
    expect(sent).toEqual([]);
    expect(s.pending()).toBe(0);
    s.stop();
  });
});

describe('takeaway number taken while offline', () => {
  it('takes the next free number and says which one it asked for', () => {
    const d: State = emptyState();
    d.orders['A-003'] = { w: 'w2', g: 1, at: 1, ready: false, bill: null, lines: [], kind: 'take', ref: 'other' };
    createTakeaway('A-003', 'w1', { name: 'Afi' }, 'take', 0, 'mine')(d);
    expect(d.orders['A-003'].w).toBe('w2');
    expect(d.orders['A-004']).toMatchObject({ w: 'w1', cust: { name: 'Afi' }, ref: 'mine', renumFrom: 'A-003' });
    // played again after it reached the server: nothing more
    createTakeaway('A-003', 'w1', { name: 'Afi' }, 'take', 0, 'mine')(d);
    expect(Object.keys(d.orders).sort()).toEqual(['A-003', 'A-004']);
  });
});

describe('quantity edit on a merged draft line', () => {
  const line = (uid: string, qty: number): Line => ({ uid, id: 'pils', name: 'Pils', qty, status: 'draft', detail: '', unit: 1000, note: '', dest: 'bar' });
  it('reaches the line the add was merged into', () => {
    const d: State = emptyState();
    d.orders.E1 = { w: 'w1', g: 2, at: 1, ready: false, bill: null, lines: [line('theirs', 2)] };
    const mine = line('mine', 1);
    addLine('E1', mine)(d); // replayed on the server's copy: merged into « theirs »
    expect(d.orders.E1.lines).toEqual([expect.objectContaining({ uid: 'theirs', qty: 3 })]);
    bumpLine('E1', 'mine', 1, mine)(d);
    expect(d.orders.E1.lines[0].qty).toBe(4);
    removeLine('E1', 'mine', { ...mine, qty: 2 })(d);
    expect(d.orders.E1.lines).toEqual([expect.objectContaining({ uid: 'theirs', qty: 2 })]);
  });
});
