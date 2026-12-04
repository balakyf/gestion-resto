import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EARLIER_DONE, NO_ANSWER, SIGNED_OUT, entryValue, newRid, qtyText, readRecipe, recipeCost, stockPost, type Article } from './stock';

const pils = { unit: 'btl', buy: { unit: 'casier', n: 12 }, use: null };
const jw = { unit: 'btl', buy: null, use: { unit: 'cl' as const, n: 70 } };
const riz = { unit: 'kg', buy: { unit: 'sac', n: 25 }, use: null };

describe('stock quantities', () => {
  it('shows crates and bottles, bottles and cl, or a plain number', () => {
    expect(qtyText(pils, 30)).toBe('2 casiers + 6 btl');
    expect(qtyText(pils, 24)).toBe('2 casiers');
    expect(qtyText(pils, 7)).toBe('7 btl');
    expect(qtyText(pils, -3)).toBe('−3 btl');
    expect(qtyText(jw, 2.5)).toBe('2 btl + 35 cl');
    expect(qtyText(jw, 0.5)).toBe('35 cl');
    expect(qtyText(riz, 12.5)).toBe('12,5 kg');
    expect(qtyText({ unit: 'pièce', buy: null, use: null }, 3)).toBe('3 pièces');
  });
  it('reads what is typed in crates and bottles, or bottles and cl when counting', () => {
    expect(entryValue(pils, { a: '2', b: '5' })).toBe(29);
    expect(entryValue(pils, { a: '', b: '' })).toBeNull();
    expect(entryValue(jw, { a: '1', b: '35' }, true)).toBe(1.5);
    expect(entryValue(riz, { a: '0', b: '7,5' })).toBe(7.5);
  });
  it('keeps only valid recipe lines and prices a portion', () => {
    const r = readRecipe({ base: [['a', 2], ['b', 0], 'x'], v: { Grand: [['jw', 4]] } });
    expect(r.base).toEqual([['a', 2]]);
    expect(r.v).toEqual({ Grand: [['jw', 4]] });
    const arts = [{ id: 'jw', cost: 28000, use: { unit: 'cl', n: 70 } }, { id: 'a', cost: 100, use: null }] as unknown as Article[];
    expect(recipeCost([['jw', 4], ['a', 2]], arts)).toBe(1600 + 200);
  });
});

describe('stock writes after a lost answer', () => {
  // a server that records each request id once, and a network that can drop the answer after the server acted
  let applied: Map<string, unknown>, recorded: unknown[], drop: boolean, signedOut: boolean;
  beforeEach(() => {
    applied = new Map(); recorded = []; drop = false; signedOut = false;
    vi.stubGlobal('fetch', async (_url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
      const res = (data: unknown) => ({ status: 200, json: async () => data });
      if (init.method !== 'POST') return res({ articles: [], moves: [], transfers: [], counts: [] });
      if (signedOut) return { status: 401, json: async () => ({ error: 'Non connecté' }) };
      const rid = init.headers!['x-request-id'];
      if (!applied.has(rid)) { recorded.push(JSON.parse(init.body!)); applied.set(rid, { ok: true, n: recorded.length }); }
      if (drop) { drop = false; throw new TypeError('network'); }
      return res(applied.get(rid));
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sent again unchanged, it is recorded once', async () => {
    const rid = newRid();
    drop = true;
    expect(await stockPost('/moves', { qty: 12 }, rid)).toEqual({ ok: false, error: NO_ANSWER });
    expect(await stockPost('/moves', { qty: 12 }, rid)).toMatchObject({ ok: true });
    expect(recorded).toEqual([{ qty: 12 }]);
  });

  it('the sheet closed and opened again: the lost write is settled first, the new one held back', async () => {
    drop = true;
    expect((await stockPost('/moves', { qty: 12 }, newRid())).ok).toBe(false);
    expect(await stockPost('/moves', { qty: 12 }, newRid())).toEqual({ ok: false, error: EARLIER_DONE });
    expect(recorded).toEqual([{ qty: 12 }]);
  });

  it('the quantity changed before trying again: no success is shown for a quantity the server did not take', async () => {
    const rid = newRid();
    drop = true;
    expect((await stockPost('/moves', { qty: 12 }, rid)).ok).toBe(false);
    expect(await stockPost('/moves', { qty: 10 }, rid)).toEqual({ ok: false, error: EARLIER_DONE });
    expect(recorded).toEqual([{ qty: 12 }]);
    // sent once more after checking: a new action, recorded as typed
    expect(await stockPost('/moves', { qty: 10 }, rid)).toMatchObject({ ok: true });
    expect(recorded).toEqual([{ qty: 12 }, { qty: 10 }]);
  });

  it('signed out before the retry: the lost write is kept and settled after signing in, before anything new', async () => {
    drop = true;
    expect((await stockPost('/moves', { qty: 24 }, newRid())).ok).toBe(false);
    signedOut = true;
    expect(await stockPost('/moves', { qty: 24 }, newRid())).toEqual({ ok: false, error: SIGNED_OUT });
    signedOut = false;
    expect(await stockPost('/moves', { qty: 24 }, newRid())).toEqual({ ok: false, error: EARLIER_DONE });
    expect(recorded).toEqual([{ qty: 24 }]);
  });
});
