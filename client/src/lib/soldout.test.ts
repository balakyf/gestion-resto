import { describe, expect, it } from 'vitest';
import { choiceOut, isExpired, isOut, lineOut, optKey, supplements } from './soldout';
import type { Category, Item, SoldOut } from './types';

const so = (x: Partial<SoldOut> = {}): SoldOut => ({ out: true, at: 0, by: 'K', station: 'cuisine', name: 'X', ...x });
const cats: Category[] = [{ id: 'pl', name: 'Poulets', dest: 'cuisine' }, { id: 'su', name: 'Suppléments', dest: 'cuisine' }, { id: 'bo', name: 'Bières', dest: 'bar' }];
const items: Item[] = [
  { id: 'q', name: 'Quart de poulet', cat: 'pl', price: 3000, groups: [{ label: 'Accompagnement', req: true, choices: [['Attiéké', 0], ['Alloco', 0], ['Frites locales', 0]] }, { label: 'Taille', variant: true, choices: [['Grand', 4000]] }] },
  { id: 'a', name: 'Attiéké', cat: 'su', price: 500, groups: [] },
  { id: 'b', name: 'Flag', cat: 'bo', price: 800, groups: [{ label: 'Avec', choices: [['Glaçons', 0]] }] },
];

describe('sold out', () => {
  it('builds the same key for a supplement however it is written', () => {
    expect(optKey('Frites locales')).toBe('opt~frites-locales');
    expect(optKey(' Attiéké ')).toBe(optKey('attieke'));
  });
  it('lists the supplements of a station once each, without sizes, and ties a supplement item to its choice', () => {
    const s = supplements(items, cats, 'cuisine');
    expect(s.map(x => x.name)).toEqual(['Alloco', 'Attiéké', 'Frites locales']);
    expect(s.find(x => x.name === 'Attiéké')!.keys).toEqual(['opt~attieke', 'a']);
    expect(supplements(items, cats, 'bar').map(x => x.name)).toEqual(['Glaçons']);
  });
  it('counts « pas encore prêt » as off sale only until its time', () => {
    expect(isOut(so(), 1000)).toBe(true);
    expect(isOut(so({ until: 2000 }), 1000)).toBe(true);
    expect(isOut(so({ until: 2000 }), 2000)).toBe(false);
    expect(isExpired(so({ until: 2000 }), 2500)).toBe(true);
    expect(isExpired(so(), 2500)).toBe(false);
  });
  it('finds an off-sale supplement in an order line', () => {
    const menu = { 'opt~alloco': so({ name: 'Alloco' }) };
    expect(choiceOut(menu, 'Alloco')?.name).toBe('Alloco');
    expect(lineOut(menu, { id: 'q', detail: 'Alloco · Grand' })?.name).toBe('Alloco');
    expect(lineOut(menu, { id: 'q', detail: 'Attiéké' })).toBeNull();
  });
});
