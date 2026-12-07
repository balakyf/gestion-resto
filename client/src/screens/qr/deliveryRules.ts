// The small rules of the delivery page (the main address): phone format, the orders kept on the phone, the
// steps of an order, and why ordering is closed. The server checks all of this again.
import type { Hours } from '../../lib/types';

export type WebStatus = 'waiting' | 'refused' | 'confirmed' | 'preparing' | 'ready' | 'out' | 'delivered' | 'cancelled';
export interface Saved { id: string; at: number }

/** 8 digits once spaces and an optional +228 / 228 are taken away (same rule as the server) */
export const telDigits = (t: string): string => { const d = String(t || '').replace(/\D/g, ''); return d.length === 11 && d.startsWith('228') ? d.slice(3) : d; };

const DAY = 24 * 3600000;
/** the phone keeps the last 5 orders of the last 24 hours, newest first */
export const keepOrders = (list: unknown, now: number): Saved[] =>
  (Array.isArray(list) ? list : [])
    .filter((o): o is Saved => !!o && typeof o.id === 'string' && !!o.id && typeof o.at === 'number' && now - o.at < DAY)
    .sort((a, b) => b.at - a.at).slice(0, 5);

export const LABEL: Record<WebStatus, string> = {
  waiting: 'En attente d’appel', refused: 'Refusée', confirmed: 'Confirmée', preparing: 'En préparation',
  ready: 'Prête', out: 'En route', delivered: 'Livrée', cancelled: 'Annulée',
};
export const STEPS: WebStatus[] = ['waiting', 'confirmed', 'preparing', 'ready', 'out', 'delivered'];
export const stepOf = (s: string): number => STEPS.indexOf(s as WebStatus);
/** no more polling once the order is over */
export const isFinal = (s: string): boolean => s === 'delivered' || s === 'refused' || s === 'cancelled';

export const closedText = (reason: 'hours' | 'paused' | null, h: Hours): string => reason === 'paused'
  ? 'Nous ne prenons plus de commandes en ligne pour le moment. Réessayez un peu plus tard.'
  : 'Fermé pour le moment. Commandes en ligne de ' + h.from + ' à ' + h.to + '.';
