import { describe, it, expect } from 'vitest';
import { entryValue, qtyText, readRecipe, recipeCost, type Article } from './stock';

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
