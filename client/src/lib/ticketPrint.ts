// Bons imprimés de secours: kitchen and bar tickets on the 80 mm printer, so service goes on if a screen fails.
// The station's screen can print each new ticket as it arrives; the cashier can do the same for a station whose
// screen is down. A printed ticket is remembered on the device, so a reload does not print it again.
import { useEffect, useRef } from 'react';
import { hm, money } from './format';
import { printHtml } from './print';
import { tickets, type Ticket } from './tickets';
import type { Dest, State } from './types';

const esc = (x: unknown) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export interface TicketCtx { station: Dest; zoneOf: (tid: string) => string; waiterOf: (id: string | null) => string }

export function ticketHtml(t: Ticket, c: TicketCtx, now = Date.now()): string {
  const head = t.take ? 'À EMPORTER ' + t.tid : 'TABLE ' + t.tid;
  const sub = [t.take ? t.cust : c.zoneOf(t.tid), t.qr ? 'Commande QR' : '', t.w ? 'Serveur : ' + c.waiterOf(t.w) : ''].filter(Boolean).join(' · ');
  let h = '<div class="c b">' + (c.station === 'bar' ? 'BAR' : 'CUISINE') + ' · BON</div><div class="c huge">' + esc(head) + '</div>';
  if (sub) h += '<div class="c">' + esc(sub) + '</div>';
  h += '<div class="c">Envoyé à ' + hm(t.sentAt) + ' · imprimé à ' + hm(now) + '</div><hr>';
  for (const l of t.lines) {
    if (l.cancelled) continue;
    h += '<div class="big">' + l.qty + ' × ' + esc(l.name) + '</div>';
    // the kitchen knows the portion by its price
    if (c.station === 'cuisine' && l.unit > 0) h += '<div class="d b">' + money(l.unit) + (l.qty > 1 ? ' pièce' : '') + '</div>';
    if (l.take && !t.take) h += '<div class="b">** À EMPORTER **</div>';
    if (l.detail) h += '<div class="d">' + esc(l.detail) + '</div>';
    if (l.note) h += '<div class="d b">« ' + esc(l.note) + ' »</div>';
  }
  return h + '<hr>';
}

export function printTickets(list: Ticket[], c: TicketCtx): void {
  if (!list.length) return;
  const now = Date.now();
  printHtml(list.map((t, i) => '<div' + (i < list.length - 1 ? ' class="pb"' : '') + '>' + ticketHtml(t, c, now) + '</div>').join(''));
}

// ---------- automatic printing of new tickets ----------
const KEEP = 12 * 3600000;
const key = (station: Dest) => 'av-printed-' + station;
function loadPrinted(station: Dest): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(key(station)) || '{}');
    const out: Record<string, number> = {};
    for (const [k, at] of Object.entries(v && typeof v === 'object' ? v : {})) if (typeof at === 'number' && Date.now() - at < KEEP) out[k] = at;
    return out;
  } catch { return {}; }
}
function savePrinted(station: Dest, p: Record<string, number>): void {
  try { localStorage.setItem(key(station), JSON.stringify(p)); } catch { /* private mode */ }
}

const onKey = (station: Dest, where: string) => 'av-autoprint-' + where + '-' + station;
export function autoPrintOn(station: Dest, where: string): boolean {
  try { return localStorage.getItem(onKey(station, where)) === 'on'; } catch { return false; }
}
/** turning it on marks the tickets already there as printed: only what arrives from now on comes out */
export function setAutoPrint(st: State, station: Dest, where: string, on: boolean): void {
  try { localStorage.setItem(onKey(station, where), on ? 'on' : 'off'); } catch { /* private mode */ }
  if (on) {
    const p = loadPrinted(station);
    for (const t of tickets(st, station)) p[t.id] ||= Date.now();
    savePrinted(station, p);
  }
}
/** marks tickets printed by hand, so automatic printing does not print them again */
export function markPrinted(station: Dest, list: Ticket[]): void {
  const p = loadPrinted(station);
  for (const t of list) p[t.id] = Date.now();
  savePrinted(station, p);
}

/** prints every new ticket of `station` that this device has not printed yet, while `on` */
export function useAutoPrint(st: State, stations: Dest[], on: (station: Dest) => boolean, ctx: (station: Dest) => TicketCtx): void {
  const busy = useRef(false);
  useEffect(() => {
    if (busy.current) return;
    for (const station of stations) {
      if (!on(station)) continue;
      const p = loadPrinted(station);
      const fresh = tickets(st, station).filter(t => t.status === 'new' && !p[t.id]).sort((a, b) => a.sentAt - b.sentAt);
      if (!fresh.length) continue;
      for (const t of fresh) p[t.id] = Date.now();
      savePrinted(station, p);
      busy.current = true;
      try { printTickets(fresh, ctx(station)); } finally { busy.current = false; }
    }
  });
}
