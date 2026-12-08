import { describe, it, expect } from 'vitest';
import { addLine, lateAt, lateProblem, linesTotal, setQty, type LateLine } from './lateSales';

const poulet = (sel: Record<number, number[]>, unit = 7500) => ({ id: 'poulet', name: 'Poulet braisé', sel, detail: '', unit, dest: 'cuisine' as const });
const riz = { id: 'riz', name: 'Riz gras', sel: {}, detail: '', unit: 3000, dest: 'cuisine' as const };

describe('late sale ticket', () => {
  it('puts the same item with the same options on one line, whatever order they were ticked in', () => {
    let l: LateLine[] = [];
    l = addLine(l, poulet({ 0: [1], 2: [0, 1] }));
    l = addLine(l, poulet({ 2: [1, 0], 0: [1] }));
    l = addLine(l, poulet({ 0: [0] }, 4000));
    l = addLine(l, riz);
    expect(l.map(x => [x.id, x.qty])).toEqual([['poulet', 2], ['poulet', 1], ['riz', 1]]);
    expect(linesTotal(l)).toBe(2 * 7500 + 4000 + 3000);
    l = setQty(l, l[0].key, 5);
    expect(l[0].qty).toBe(5);
    l = setQty(l, l[2].key, 0);
    expect(l.map(x => x.id)).toEqual(['poulet', 'poulet']);
  });

  it('reads the date and the hour, and says what is missing', () => {
    const now = new Date('2026-12-08T12:00:00').getTime();
    expect(lateAt('2026-12-07', '21:30')).toBe(new Date('2026-12-07T21:30:00').getTime());
    expect(lateAt('2026-12-07', '')).toBeNaN();
    const one = addLine([], riz);
    expect(lateProblem(NaN, one, now)).toBe('Indiquez la date et l’heure de la vente.');
    expect(lateProblem(lateAt('2026-12-08', '14:00'), one, now)).toBe('La vente est dans le futur.');
    expect(lateProblem(lateAt('2026-10-01', '14:00'), one, now)).toBe('Une vente de plus de 31 jours ne peut plus être ajoutée.');
    expect(lateProblem(lateAt('2026-12-07', '21:30'), [], now)).toBe('Ajoutez au moins un article.');
    expect(lateProblem(lateAt('2026-12-07', '21:30'), one, now)).toBe('');
  });
});
