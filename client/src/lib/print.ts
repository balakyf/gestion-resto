// Receipts and till reports, printed by the browser on the 80 mm thermal printer (#av-print, see base.css).
import { fmt, hm } from './format';
import { toast } from './toast';
import type { CashMove, Discount, Settings, Shift } from './types';

export interface ReceiptBill {
  src: string; w: string | null; lines: { name: string; qty: number; detail: string; variant?: string; unit: number }[];
  discount: Discount | null; total: number; recv?: number; change?: number; paidAt?: number; ticket?: number;
  doc?: 'ticket' | 'invoice'; invName?: string; invNif?: string; cashier?: string; status: string;
}

/** "Table E4", "À emporter A-003", "Livraison L-002" */
export const billLabel = (src: string): string =>
  src.indexOf('A-') === 0 ? 'À emporter ' + src : src.indexOf('L-') === 0 ? 'Livraison ' + src : 'Table ' + src;

export const subTotal = (b: { lines: { qty: number; unit: number }[] }): number => b.lines.reduce((a, l) => a + l.qty * l.unit, 0);

/** « Poulet braisé + Alloco + Piment »: the dish and its extras on one line, without the size (grand, petit) */
export function lineText(l: { name: string; detail: string; variant?: string }): string {
  const parts = (l.detail || '').split(' · ').map(x => x.trim()).filter(Boolean);
  const i = l.variant ? parts.indexOf(l.variant) : -1;
  if (i >= 0) parts.splice(i, 1);
  return [l.name, ...parts].join(' + ');
}

/** what a customer's ticket shows: the waiter's code but no names, no VAT, only the total, the cash received and the change */
export interface Receipt {
  name: string; addr: string; site: string; ids: string; footer: string; doc: string; no: string; date: string; table: string; who: string;
  lines: { text: string; total: string }[];
  sub: string; disc: string; discLabel: string; total: string; recv: string; change: string; cancelled: boolean;
}

/** waiterCode: the 3-digit code of the waiter (Staff.code), empty for a counter order */
export function receipt(b: ReceiptBill, st: Settings, waiterCode: string): Receipt {
  const tot = b.total, d = new Date(b.paidAt || Date.now());
  return {
    name: (st.name || 'Au Village').toUpperCase(), addr: [st.address, st.phone ? 'Tél. ' + st.phone : ''].filter(Boolean).join(' · '), site: (st.website || '').trim(),
    ids: [st.nif ? 'NIF : ' + st.nif : '', st.rccm ? 'RCCM : ' + st.rccm : ''].filter(Boolean).join(' · '), footer: st.footer || 'Merci de votre visite',
    doc: 'TICKET DE CAISSE', no: 'N° ' + (b.ticket ? String(b.ticket).padStart(6, '0') : '……'),
    date: d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + hm(d), table: billLabel(b.src),
    who: waiterCode ? 'Serveur : ' + waiterCode : '',
    lines: b.lines.map(l => ({ text: l.qty + ' ' + lineText(l), total: fmt(l.qty * l.unit) })),
    sub: fmt(subTotal(b)), disc: b.discount ? '−' + fmt(b.discount.amount) : '', discLabel: b.discount ? 'Remise ' + b.discount.label : '',
    total: fmt(tot) + ' FCFA', recv: fmt(b.recv || 0), change: fmt(b.change || 0), cancelled: b.status === 'cancelled',
  };
}

const esc = (x: unknown) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const row = (a: string, b: string, cls?: string) => '<div class="r' + (cls ? ' ' + cls : '') + '"><span>' + esc(a) + '</span><span>' + esc(b) + '</span></div>';

export function printHtml(html: string): void {
  let el = document.getElementById('av-print');
  if (!el) { el = document.createElement('div'); el.id = 'av-print'; document.body.appendChild(el); }
  el.innerHTML = html;
  try { window.print(); } catch { toast('Impression impossible : vérifiez l’imprimante', true); }
}

export function printReceipt(r: Receipt, copy = false): void {
  let h = '<div class="c big">' + esc(r.name) + '</div>' + (r.addr ? '<div class="c">' + esc(r.addr) + '</div>' : '') + (r.site ? '<div class="c">' + esc(r.site) + '</div>' : '') + (r.ids ? '<div class="c">' + esc(r.ids) + '</div>' : '') + '<hr>';
  h += row(r.doc, r.no, 'b') + row(r.date, r.table) + (r.who ? '<div>' + esc(r.who) + '</div>' : '');
  if (copy) h += '<div class="c b">COPIE</div>';
  if (r.cancelled) h += '<div class="c b">ANNULÉ</div>';
  h += '<hr>' + r.lines.map(l => row(l.text, l.total)).join('') + '<hr>';
  // the sub-total only matters when a discount comes off it
  h += (r.disc ? row('Sous-total', r.sub) + row(r.discLabel, r.disc) : '') + row('TOTAL', r.total, 'b big');
  h += row('Espèces reçues', r.recv) + row('Monnaie rendue', r.change) + '<hr><div class="c">' + esc(r.footer) + '</div>';
  printHtml(h);
}

/** the addition: the bill the waiter brings to the table before payment, with no ticket number and no cash lines */
export function additionHtml(r: Receipt): string {
  let h = '<div class="c big">' + esc(r.name) + '</div>' + (r.addr ? '<div class="c">' + esc(r.addr) + '</div>' : '') + '<hr>';
  h += '<div class="c b big">ADDITION</div>' + row(r.date, r.table) + (r.who ? '<div>' + esc(r.who) + '</div>' : '');
  h += '<hr>' + r.lines.map(l => row(l.text, l.total)).join('') + '<hr>';
  h += (r.disc ? row('Sous-total', r.sub) + row(r.discLabel, r.disc) : '') + row('TOTAL', r.total, 'b big');
  return h + '<hr><div class="c">Ceci n’est pas un ticket de caisse</div>';
}

/** several additions in one print job, each on its own piece of paper */
export function printAdditions(rs: Receipt[]): void {
  if (!rs.length) return;
  printHtml(rs.map((r, i) => '<div' + (i < rs.length - 1 ? ' class="pb"' : '') + '>' + additionHtml(r) + '</div>').join(''));
}

const MOVE_LABEL: Record<string, string> = { marche: 'Marché', banque: 'Banque', depense: 'Dépense', autre: 'Autre', monnaie: 'Monnaie', retour: 'Reste du marché' };

export function printZ(z: Shift, st: Settings, nPaid: number, nCancelled: number, moves: CashMove[] = [], sales: [string, string][] = []): void {
  const F = (n: number) => fmt(n) + ' F', d = new Date(z.closedAt || Date.now()), gap = z.gap || 0;
  let h = '<div class="c big">' + esc((st.name || 'Au Village').toUpperCase()) + '</div><div class="c b">CLÔTURE DE CAISSE</div><hr>';
  h += row('Ouverte', (z.openedAt ? hm(z.openedAt) : '') + ' · ' + (z.openedBy || '')) + row('Clôturée', d.toLocaleDateString('fr-FR') + ' ' + hm(d) + ' · ' + (z.closedBy || '')) + '<hr>';
  h += row('Tickets encaissés', String(nPaid)) + row('Tickets annulés', String(nCancelled));
  if (sales.length) h += '<hr>' + sales.map(([a, b]) => row(a, b, 'b')).join('') + '<hr>';
  h += row('Fond de caisse', F(z.float));
  const ok = moves.filter(m => m.status === 'ok'), mIn = z.movesIn ?? ok.filter(m => m.kind === 'in').reduce((a, m) => a + m.amount, 0), mOut = z.movesOut ?? ok.filter(m => m.kind === 'out').reduce((a, m) => a + m.amount, 0);
  h += row('Encaissements espèces', F(z.cashSales ?? (z.expected || 0) - z.float - mIn + mOut));
  if (mIn) h += row('Apports', '+' + F(mIn));
  if (mOut) h += row('Retraits', '−' + F(mOut));
  h += row('Attendu', F(z.expected || 0), 'b') + row('Compté', F(z.counted || 0), 'b') + row('Écart', (gap > 0 ? '+' : gap < 0 ? '−' : '') + F(Math.abs(gap)), 'b big');
  if (ok.length) {
    h += '<hr><div class="b">Retraits et apports</div>' + ok.map(m => row(hm(m.at || 0) + ' ' + (MOVE_LABEL[m.reason] || m.reason) + (m.label ? ' · ' + m.label : '') + ' · ' + (m.who || ''), (m.kind === 'out' ? '−' : '+') + fmt(m.amount))).join('');
  }
  if (z.countedDetail?.length) {
    h += '<hr>' + z.countedDetail.filter(x => x.n).map(x => row(x.n + ' × ' + fmt(x.value) + ' (' + x.kind.toLowerCase() + ')', fmt(x.n * x.value))).join('');
  }
  printHtml(h);
}
