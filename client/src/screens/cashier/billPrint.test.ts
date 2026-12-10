import { describe, expect, it } from 'vitest';
import { billPrintKey, billsToPrint, MAX_AGE } from './billPrint';
import type { Bill } from './bills';

const NOW = 1_000_000_000;
const bill = (o: Partial<Bill> = {}): Bill => ({
  id: 'E1', src: 'E1', zone: '', w: 'ama', g: 0, at: NOW - 1000, mode: 'print', outdated: 0, status: 'pending', discount: null,
  lines: [{ name: 'Pils', qty: 1, detail: '', unit: 600 }], ...o,
});

describe('additions printed at the till', () => {
  it('prints a bill asked « Imprimer à la caisse », once', () => {
    const b = bill();
    expect(billsToPrint([b], {}, NOW)).toEqual([b]);
    expect(billsToPrint([b], { [billPrintKey(b)]: NOW }, NOW)).toEqual([]);
  });

  it('prints again when the waiter asks again after a change', () => {
    const first = bill({ at: NOW - 5000 }), again = bill({ at: NOW - 100 });
    expect(billsToPrint([again], { [billPrintKey(first)]: NOW }, NOW)).toEqual([again]);
  });

  it('leaves bills shown on the tablet or paid at the counter, outdated bills and old bills', () => {
    const pend = [bill({ id: 'A', mode: 'tablet' }), bill({ id: 'B', mode: 'counter' }), bill({ id: 'C', outdated: NOW - 10 }), bill({ id: 'D', at: NOW - MAX_AGE - 1 })];
    expect(billsToPrint(pend, {}, NOW)).toEqual([]);
  });

  it('prints the oldest first', () => {
    const late = bill({ id: 'E2', at: NOW - 100 }), early = bill({ id: 'E3', at: NOW - 9000 });
    expect(billsToPrint([late, early], {}, NOW).map(b => b.id)).toEqual(['E3', 'E2']);
  });
});
