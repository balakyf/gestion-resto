import { describe, it, expect } from 'vitest';
import { addDays, businessDay, pnl, pnlTotals, rangeLabel, rangeOf, signed, type Report } from './reports';
import { workbook, zip } from './xlsx';
import { reportSheets } from '../screens/manager/reportExport';

const at = (s: string) => new Date(s).getTime(); // local time

describe('report periods', () => {
  it('starts a business day at 05:00', () => {
    expect(businessDay(at('2026-12-07T01:30:00'))).toBe('2026-12-06');
    expect(businessDay(at('2026-12-07T05:00:00'))).toBe('2026-12-07');
  });
  it('gives the range of each period', () => {
    const now = at('2026-12-07T02:00:00'); // still the night of the 6th
    expect(rangeOf('today', now)).toEqual({ from: '2026-12-06', to: '2026-12-06' });
    expect(rangeOf('yesterday', now)).toEqual({ from: '2026-12-05', to: '2026-12-05' });
    expect(rangeOf('7', now)).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(rangeOf('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-06' });
    expect(rangeOf('custom', now, { from: '2026-12-03', to: '2026-11-01' })).toEqual({ from: '2026-11-01', to: '2026-12-03' });
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
  it('names a range in French', () => {
    expect(rangeLabel('2026-12-06', '2026-12-06')).toBe('6 déc. 2026');
    expect(rangeLabel('2026-12-01', '2026-12-06')).toBe('1 – 6 déc. 2026');
    expect(rangeLabel('2026-11-28', '2026-12-04')).toBe('28 nov. – 4 déc. 2026');
  });
});

const REP: Report = {
  from: '2026-12-06', to: '2026-12-07', dayStart: 5,
  totals: { cui: 22500, bar: 5000, disc: 1000, net: 26500, vat: 4042, ht: 22458, tickets: 3, covers: 7, cancelled: { n: 1, amount: 7500 } },
  stock: { cogsBar: 800, cogsCui: 1500, losses: 400, gaps: -400 }, gross: 20158,
  expenses: { achats: 2000, factures: 10000, fournisseurs: 50000, salaires: 3000 },
  days: [{ day: '2026-12-06', cui: 15000, bar: 5000, disc: 1000, net: 19000, tickets: 2, covers: 5 }, { day: '2026-12-07', cui: 7500, bar: 0, disc: 0, net: 7500, tickets: 1, covers: 2 }],
  cats: [{ id: 'grillades', name: 'Grillades', dest: 'cuisine', qty: 3, amount: 22500 }, { id: 'bieres', name: 'Bières', dest: 'bar', qty: 5, amount: 5000 }],
  items: [{ id: 'poulet', name: 'Poulet braisé', cat: 'grillades', dest: 'cuisine', qty: 3, amount: 22500 }, { id: 'pils', name: 'Pils', cat: 'bieres', dest: 'bar', qty: 5, amount: 5000 }],
  methods: { cash: 19000, momo: 7500 },
};

describe('profit and loss statement', () => {
  it('goes from sales to the result: purchases, gross margin, charges and salaries; drinks suppliers left to the stock', () => {
    const lines = pnl(REP);
    expect(lines.map(l => [l.label, (l.sign || 1) * l.amount])).toEqual([
      ['Ventes cuisine', 22500], ['Ventes bar', 5000], ['Remises et offerts', -1000], ['Chiffre d’affaires TTC', 26500],
      ['TVA collectée (18 %)', -4042], ['Chiffre d’affaires HT', 22458], ['Coût des boissons (sorties de stock bar)', -800],
      ['Coût cuisine (sorties de stock cuisine)', -1500], ['Achats cuisine (dépenses)', -2000], ['Pertes de stock (casse, périmés, repas, offerts)', -400],
      ['Écarts d’inventaire et de transfert', 400], ['Marge brute', 18158], ['Électricité & eau', -10000], ['Salaires & avances', -3000], ['Résultat', 5158],
    ]);
    expect(pnlTotals(REP)).toMatchObject({ gross: 18158, charges: 13000, payroll: 3000, result: 5158, suppliers: 50000 });
    const loss = pnl({ ...REP, expenses: { factures: 40000 } }).at(-1)!;
    expect(signed(loss, n => String(n))).toBe('−19842');
    expect(signed(lines[2], n => String(n))).toBe('−1000');
  });
});

/** reads a zip of stored files back: name → text */
function unzip(b: Uint8Array): Record<string, string> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out: Record<string, string> = {};
  let p = 0;
  while (v.getUint32(p, true) === 0x04034b50) {
    const size = v.getUint32(p + 18, true), n = v.getUint16(p + 26, true), x = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(b.slice(p + 30, p + 30 + n)), data = b.slice(p + 30 + n + x, p + 30 + n + x + size);
    out[name] = new TextDecoder().decode(data);
    p += 30 + n + x + size;
  }
  return out;
}

describe('Excel export', () => {
  it('writes a zip whose central directory finds every file', () => {
    const z = zip([{ name: 'a.txt', data: new TextEncoder().encode('bonjour') }, { name: 'é/b.txt', data: new Uint8Array([1, 2, 3]) }]);
    expect(unzip(z)['a.txt']).toBe('bonjour');
    const v = new DataView(z.buffer), end = z.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
  });

  it('builds the report workbook: summary, days, categories, items, tickets', () => {
    const tickets = [{ day: '2026-12-06', at: at('2026-12-06T20:15:00'), ticket: 12, src: 'E4', w: 'kossi', g: 2, cashier: 'Akossiwa T.', method: 'cash', doc: 'ticket' as const, sub: 8500, disc: 500, total: 8000, status: 'paid' as const, cancelReason: '' }];
    const sheets = reportSheets(REP, tickets, { name: 'Au Village & Cie' }, id => (id === 'kossi' ? 'Kossi A.' : '—'));
    expect(sheets.map(s => s.name)).toEqual(['Résumé', 'Par jour', 'Par catégorie', 'Articles', 'Tickets', 'Dépenses']);
    const files = unzip(workbook(sheets));
    expect(Object.keys(files)).toContain('xl/worksheets/sheet5.xml');
    expect(files['xl/workbook.xml']).toContain('name="Par catégorie"');
    expect(files['xl/worksheets/sheet1.xml']).toContain('Au Village &amp; Cie');
    expect(files['xl/worksheets/sheet1.xml']).toContain('<v>-1000</v>');
    expect(files['xl/worksheets/sheet5.xml']).toContain('Table E4');
    expect(files['xl/worksheets/sheet5.xml']).toContain('Kossi A.');
  });
});
