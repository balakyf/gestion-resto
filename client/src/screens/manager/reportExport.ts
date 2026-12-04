// Exports of the sales report: an Excel workbook, and an A4 page the browser prints or saves as PDF.
import { fmt } from '../../lib/format';
import { billLabel } from '../../lib/print';
import { METHOD_LABEL, dayDate, expCatName, dayLabel, pct, pnl, pnlTotals, rangeLabel, signed, type Report, type TicketRow } from '../../lib/reports';
import type { Settings } from '../../lib/types';
import { SRC_LABEL, type Expense } from '../../lib/expenses';
import { workbook, download, XLSX_TYPE, type Cell, type SheetDef } from '../../lib/xlsx';

const B = (v: string | number | Date) => ({ v, bold: true });
const F = (n: number) => fmt(n) + ' F';

export const reportFileName = (r: Report, ext: string) => 'au-village-rapport-' + (r.from === r.to ? r.from : r.from + '_' + r.to) + '.' + ext;

export function reportSheets(r: Report, tickets: TicketRow[], st: Settings, who: (id: string | null) => string, expenses: Expense[] = []): SheetDef[] {
  const t = r.totals;
  const summary: Cell[][] = [
    [B(st.name || 'Au Village')], ['Rapport des ventes · ' + rangeLabel(r.from, r.to)], ['Journée de ' + r.dayStart + ' h à ' + r.dayStart + ' h le lendemain · montants en FCFA'], [],
    [B('Compte de résultat'), B('Montant')],
    ...pnl(r).map(l => [l.total ? B(l.label) : l.label, { v: (l.sign === -1 ? -1 : 1) * l.amount, bold: !!l.total, money: true }] as Cell[]),
    [], [B('Indicateurs'), B('Valeur')],
    ['Tickets encaissés', t.tickets], ['Couverts', t.covers], ['Ticket moyen', { v: t.tickets ? Math.round(t.net / t.tickets) : 0, money: true }],
    ['Tickets annulés', t.cancelled.n], ['Montant des tickets annulés', { v: t.cancelled.amount, money: true }],
  ];
  const methods = Object.entries(r.methods);
  if (methods.length) summary.push([], [B('Encaissements par mode'), B('Montant')], ...methods.map(([m, v]) => [METHOD_LABEL[m] || m, { v, money: true }] as Cell[]));

  const days: Cell[][] = [[B('Journée'), B('Cuisine'), B('Bar'), B('Remises'), B('CA TTC'), B('Tickets'), B('Couverts'), B('Ticket moyen')],
    ...r.days.map(d => [dayDate(d.day), d.cui, d.bar, d.disc, d.net, { v: d.tickets, money: false }, { v: d.covers, money: false }, d.tickets ? Math.round(d.net / d.tickets) : 0] as Cell[]),
    [B('Total'), B(t.cui), B(t.bar), B(t.disc), B(t.net), { v: t.tickets, bold: true, money: false }, { v: t.covers, bold: true, money: false }, B(t.tickets ? Math.round(t.net / t.tickets) : 0)]];
  const gross = t.cui + t.bar;
  const cats: Cell[][] = [[B('Catégorie'), B('Poste'), B('Quantité'), B('Montant'), B('Part')],
    ...r.cats.map(c => [c.name, c.dest === 'bar' ? 'Bar' : 'Cuisine', { v: c.qty, money: false }, c.amount, pct(c.amount, gross)] as Cell[])];
  const items: Cell[][] = [[B('Article'), B('Catégorie'), B('Poste'), B('Quantité'), B('Montant')],
    ...r.items.map(i => [i.name, r.cats.find(c => c.id === i.cat)?.name || '', i.dest === 'bar' ? 'Bar' : 'Cuisine', { v: i.qty, money: false }, i.amount] as Cell[])];
  const tk: Cell[][] = [[B('N°'), B('Date et heure'), B('Journée'), B('Commande'), B('Serveur'), B('Couverts'), B('Caisse'), B('Mode'), B('Document'), B('Sous-total'), B('Remise'), B('Total'), B('Statut'), B('Motif d’annulation')],
    ...tickets.map(x => [{ v: x.ticket, money: false }, new Date(x.at), dayDate(x.day), billLabel(x.src), x.w ? who(x.w) : 'Comptoir', { v: x.g, money: false }, x.cashier, METHOD_LABEL[x.method] || x.method, x.doc === 'invoice' ? 'Facture' : 'Ticket', x.sub, x.disc, x.total, x.status === 'cancelled' ? 'Annulé' : 'Encaissé', x.cancelReason] as Cell[])];
  const exp: Cell[][] = [[B('Date'), B('Libellé'), B('Catégorie'), B('Payé depuis'), B('Saisi par'), B('Montant'), B('Statut'), B('Note')],
    ...expenses.map(e => [dayDate(e.day), e.label, expCatName(e.cat), SRC_LABEL[e.src]?.[0] || e.src, e.who, e.amount, e.status === 'cancelled' ? 'Annulée · ' + (e.cancelReason || '') : '', e.note] as Cell[])];
  return [
    { name: 'Résumé', rows: summary, widths: [52, 18], moneyCols: [] },
    { name: 'Par jour', rows: days, widths: [14, 14, 14, 12, 14, 10, 10, 14], moneyCols: [1, 2, 3, 4, 7] },
    { name: 'Par catégorie', rows: cats, widths: [30, 10, 12, 14, 8], moneyCols: [3] },
    { name: 'Articles', rows: items, widths: [36, 26, 10, 12, 14], moneyCols: [4] },
    { name: 'Tickets', rows: tk, widths: [8, 18, 12, 18, 16, 10, 16, 14, 10, 12, 10, 12, 10, 30], moneyCols: [9, 10, 11] },
    { name: 'Dépenses', rows: exp, widths: [12, 40, 22, 16, 16, 14, 24, 30], moneyCols: [5] },
  ];
}

export function exportXlsx(r: Report, tickets: TicketRow[], st: Settings, who: (id: string | null) => string, expenses: Expense[] = []): void {
  download(workbook(reportSheets(r, tickets, st, who, expenses)), reportFileName(r, 'xlsx'), XLSX_TYPE);
}

const esc = (x: unknown) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** the report as an A4 page */
export function reportHtml(r: Report, st: Settings): string {
  const t = r.totals, gross = t.cui + t.bar, k = pnlTotals(r);
  const ids = [st.address, st.phone ? 'Tél. ' + st.phone : '', st.nif ? 'NIF ' + st.nif : '', st.rccm ? 'RCCM ' + st.rccm : ''].filter(Boolean).join(' · ');
  const kpi = (l: string, v: string, s: string) => `<div class="k"><span>${esc(l)}</span><b>${esc(v)}</b><small>${esc(s)}</small></div>`;
  const rows = pnl(r).map(l => `<tr class="${l.total ? 'tot' : ''}"><td>${esc(l.label)}</td><td class="n">${esc(signed(l, F))}</td></tr>`).join('');
  const cats = r.cats.map(c => `<tr><td>${esc(c.name)}</td><td>${c.dest === 'bar' ? 'Bar' : 'Cuisine'}</td><td class="n">${esc(F(c.amount))}</td><td class="n">${pct(c.amount, gross)}</td></tr>`).join('');
  const days = r.days.length > 1 ? r.days.map(d => `<tr><td>${esc(dayLabel(d.day))}</td><td class="n">${esc(fmt(d.cui))}</td><td class="n">${esc(fmt(d.bar))}</td><td class="n">${esc(fmt(d.disc))}</td><td class="n"><b>${esc(fmt(d.net))}</b></td><td class="n">${d.tickets}</td><td class="n">${d.covers}</td></tr>`).join('') : '';
  const top = r.items.slice(0, 15).map(i => `<tr><td>${esc(i.name)}</td><td class="n">${esc(String(i.qty).replace('.', ','))}</td><td class="n">${esc(F(i.amount))}</td></tr>`).join('');
  const methods = Object.entries(r.methods);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc('Rapport ' + rangeLabel(r.from, r.to))}</title><style>
@page { size: A4; margin: 14mm 14mm 16mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 10.5pt/1.4 'Geist Variable', 'Geist', system-ui, -apple-system, 'Segoe UI', sans-serif; color: #14201B; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
header { display: flex; justify-content: space-between; align-items: flex-end; gap: 12mm; border-bottom: 2px solid #14201B; padding-bottom: 4mm; margin-bottom: 5mm; }
h1 { font-size: 18pt; margin: 0; letter-spacing: -.01em; } h2 { font-size: 12pt; margin: 6mm 0 2mm; }
.sub { color: #5E625F; font-size: 9.5pt; } .right { text-align: right; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
.k { border: 1px solid #E4E1DB; border-radius: 3mm; padding: 3mm 3.5mm; display: flex; flex-direction: column; gap: 1mm; }
.k span { font-size: 8.5pt; color: #5E625F; } .k b { font-size: 13pt; } .k small { font-size: 8pt; color: #8E918D; }
table { width: 100%; border-collapse: collapse; } td, th { padding: 1.6mm 2mm; border-bottom: 1px solid #F0EEEA; text-align: left; vertical-align: top; }
th { font-size: 8pt; text-transform: uppercase; letter-spacing: .05em; color: #8E918D; font-weight: 600; border-bottom: 1px solid #E4E1DB; }
.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
tr.tot td { font-weight: 700; background: #FBFAF8; border-top: 1px solid #E4E1DB; }
.cols { display: grid; grid-template-columns: 1.25fr 1fr; gap: 6mm; align-items: start; }
tr { break-inside: avoid; } h2 { break-after: avoid; }
footer { margin-top: 6mm; color: #8E918D; font-size: 8.5pt; }
</style></head><body>
<header><div><h1>${esc(st.name || 'Au Village')}</h1><div class="sub">${esc(ids)}</div></div>
<div class="right"><b>Rapport des ventes</b><div class="sub">${esc(rangeLabel(r.from, r.to))}</div></div></header>
<div class="kpis">${kpi('Chiffre d’affaires TTC', F(t.net), t.tickets + ' tickets · ' + t.covers + ' couverts')}${kpi('Marge brute', (k.gross < 0 ? '−' : '') + F(Math.abs(k.gross)), pct(k.gross, t.ht) + ' du CA HT')}${kpi('Charges', F(k.charges), 'dont salaires ' + F(k.payroll))}${kpi('Résultat', (k.result < 0 ? '−' : '') + F(Math.abs(k.result)), pct(k.result, t.ht) + ' du CA HT')}</div>
<div class="cols"><div><h2>Compte de résultat</h2><table>${rows}</table></div>
<div><h2>Ventes par catégorie</h2><table><thead><tr><th>Catégorie</th><th>Poste</th><th class="n">Montant</th><th class="n">Part</th></tr></thead><tbody>${cats || '<tr><td colspan="4">Aucune vente</td></tr>'}</tbody></table>
${methods.length ? `<h2>Encaissements par mode</h2><table>${methods.map(([m, v]) => `<tr><td>${esc(METHOD_LABEL[m] || m)}</td><td class="n">${esc(F(v))}</td></tr>`).join('')}</table>` : ''}</div></div>
${days ? `<h2>Chiffre d’affaires par jour</h2><table><thead><tr><th>Journée</th><th class="n">Cuisine</th><th class="n">Bar</th><th class="n">Remises</th><th class="n">CA TTC</th><th class="n">Tickets</th><th class="n">Couverts</th></tr></thead><tbody>${days}</tbody></table>` : ''}
${top ? `<h2>Articles les plus vendus</h2><table><thead><tr><th>Article</th><th class="n">Quantité</th><th class="n">Montant</th></tr></thead><tbody>${top}</tbody></table>` : ''}
<footer>Journée de ${r.dayStart} h à ${r.dayStart} h le lendemain. Coûts des ventes d’après les fiches techniques et les sorties de stock, charges d’après les dépenses saisies${k.suppliers ? ' (paiements aux fournisseurs de boissons non comptés : ' + esc(F(k.suppliers)) + ')' : ''}.${t.cancelled.n ? ' ' + t.cancelled.n + ' ticket(s) annulé(s) : ' + esc(F(t.cancelled.amount)) + '.' : ''} Édité le ${esc(new Date().toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }))}.</footer>
</body></html>`;
}

/** prints the report in a hidden frame: the browser's dialog offers « Enregistrer au format PDF » */
export function printReport(html: string): void {
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const doc = f.contentDocument!;
  doc.open(); doc.write(html); doc.close();
  const go = () => {
    try { f.contentWindow!.focus(); f.contentWindow!.print(); } finally { setTimeout(() => f.remove(), 60000); }
  };
  // give the fonts a moment so the page is laid out with them
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
  if (fonts?.ready) void fonts.ready.then(() => setTimeout(go, 50)); else setTimeout(go, 200);
}
