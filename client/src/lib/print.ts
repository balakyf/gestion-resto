// Receipts and till reports, printed by the browser on the 80 mm thermal printer (#av-print, see base.css).
import { fmt, hm } from './format';
import { toast } from './toast';
import type { CashMove, Discount, Settings, Shift, TabOwner } from './types';

export interface ReceiptBill {
  src: string; w: string | null; lines: { name: string; qty: number; detail: string; variant?: string; unit: number }[];
  discount: Discount | null; total: number; recv?: number; change?: number; paidAt?: number; ticket?: number;
  doc?: 'ticket' | 'invoice'; invName?: string; invNif?: string; cashier?: string; status: string;
  method?: string; ref?: string; op?: string; onTab?: TabOwner;
}

export const METHOD_LABEL: Record<string, string> = { cash: 'Espèces', momo: 'Mobile money', card: 'Carte', tab: 'Ardoise' };

/** the lines under the total that say how the bill was paid */
export function payRows(b: Pick<ReceiptBill, 'method' | 'recv' | 'change' | 'ref' | 'op' | 'onTab' | 'total'>): [string, string][] {
  const m = b.method || 'cash';
  if (m === 'tab') return [['Sur l’ardoise de', b.onTab?.name || '—']];
  if (m === 'momo') return [['Payé par mobile money' + (b.op ? ' · ' + b.op : ''), fmt(b.total)], ...(b.ref ? [['Réf. transaction', b.ref] as [string, string]] : [])];
  if (m === 'card') return [['Payé par carte', fmt(b.total)], ...(b.ref ? [['Réf. carte', b.ref] as [string, string]] : [])];
  return [['Espèces reçues', fmt(b.recv || 0)], ['Monnaie rendue', fmt(b.change || 0)]];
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
  sub: string; disc: string; discLabel: string; total: string; pay: [string, string][]; cancelled: boolean;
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
    total: fmt(tot) + ' FCFA', pay: payRows({ ...b, total: tot }), cancelled: b.status === 'cancelled',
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
  h += r.pay.map(([a, b]) => row(a, b)).join('') + '<hr><div class="c">' + esc(r.footer) + '</div>';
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

export interface ZSums { cash: number; momo: number; card: number; tab: number; tabCash: number; tabMomo: number; tabCard: number }

/** the Z report's figures: the server's, stored at closing, win over what this screen had loaded */
export function zFigures(z: Shift, nPaid: number, nCancelled: number, localSums?: ZSums): { sums?: ZSums; nPaid: number; nCancelled: number } {
  return z.sales ? { sums: z.sales, nPaid: z.sales.nPaid, nCancelled: z.sales.nCancelled } : { sums: localSums, nPaid, nCancelled };
}

export function printZ(z: Shift, st: Settings, localPaid: number, localCancelled: number, moves: CashMove[] = [], localSums?: ZSums): void {
  const { sums, nPaid, nCancelled } = zFigures(z, localPaid, localCancelled, localSums);
  const F = (n: number) => fmt(n) + ' F', d = new Date(z.closedAt || Date.now()), gap = z.gap || 0;
  let h = '<div class="c big">' + esc((st.name || 'Au Village').toUpperCase()) + '</div><div class="c b">CLÔTURE DE CAISSE</div><hr>';
  h += row('Ouverte', (z.openedAt ? hm(z.openedAt) : '') + ' · ' + (z.openedBy || '')) + row('Clôturée', d.toLocaleDateString('fr-FR') + ' ' + hm(d) + ' · ' + (z.closedBy || '')) + '<hr>';
  h += row('Tickets encaissés', String(nPaid)) + row('Tickets annulés', String(nCancelled)) + row('Fond de caisse', F(z.float));
  const ok = moves.filter(m => m.status === 'ok'), mIn = z.movesIn ?? ok.filter(m => m.kind === 'in').reduce((a, m) => a + m.amount, 0), mOut = z.movesOut ?? ok.filter(m => m.kind === 'out').reduce((a, m) => a + m.amount, 0);
  const tabCash = z.tabCash ?? sums?.tabCash ?? 0;
  h += row('Encaissements espèces', F(z.cashSales ?? (z.expected || 0) - z.float - mIn + mOut - tabCash));
  if (tabCash) h += row('Ardoises réglées (espèces)', F(tabCash));
  if (mIn) h += row('Apports', '+' + F(mIn));
  if (mOut) h += row('Retraits', '−' + F(mOut));
  h += row('Attendu', F(z.expected || 0), 'b') + row('Compté', F(z.counted || 0), 'b') + row('Écart', (gap > 0 ? '+' : gap < 0 ? '−' : '') + F(Math.abs(gap)), 'b big');
  if (sums && sums.momo + sums.card + sums.tab + sums.tabMomo + sums.tabCard) {
    h += '<hr><div class="b">Hors tiroir</div>';
    if (sums.momo) h += row('Ventes mobile money', F(sums.momo));
    if (sums.card) h += row('Ventes carte', F(sums.card));
    if (sums.tab) h += row('Ventes sur ardoise', F(sums.tab));
    if (sums.tabMomo) h += row('Ardoises réglées (mobile money)', F(sums.tabMomo));
    if (sums.tabCard) h += row('Ardoises réglées (carte)', F(sums.tabCard));
    h += row('Chiffre d’affaires', F(sums.cash + sums.momo + sums.card + sums.tab), 'b');
  }
  if (ok.length) {
    h += '<hr><div class="b">Retraits et apports</div>' + ok.map(m => row(hm(m.at || 0) + ' ' + (MOVE_LABEL[m.reason] || m.reason) + (m.label ? ' · ' + m.label : '') + ' · ' + (m.who || ''), (m.kind === 'out' ? '−' : '+') + fmt(m.amount))).join('');
  }
  if (z.countedDetail?.length) {
    h += '<hr>' + z.countedDetail.filter(x => x.n).map(x => row(x.n + ' × ' + fmt(x.value) + ' (' + x.kind.toLowerCase() + ')', fmt(x.n * x.value))).join('');
  }
  printHtml(h);
}
