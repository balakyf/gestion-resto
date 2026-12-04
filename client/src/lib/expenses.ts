// Expenses: read from /api/expenses, recorded with an id chosen here so a retry never records one twice.
import { api } from './api';
export { EXP_CATS, expCatName } from './reports';

export interface Expense {
  id: string; day: string; cat: string; label: string; amount: number; src: 'caisse' | 'banque'; who: string; at: number;
  status: 'ok' | 'cancelled'; ref: string; note: string; photo: boolean; cancelReason?: string; cancelledBy?: string; cancelledAt?: number;
}
export interface NewExpense { id: string; day: string; cat: string; label: string; amount: number; src: 'caisse' | 'banque'; note?: string; photo?: string | null }

export const SRC_LABEL: Record<string, [string, string]> = { caisse: ['Tiroir de caisse', 'point_of_sale'], banque: ['Banque', 'account_balance'] };
export const newExpenseId = (): string => 'dep-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
export const photoUrl = (id: string): string => '/api/expenses/' + encodeURIComponent(id) + '/photo';

const fail = (r: { status: number; data: any }, what: string) => new Error(r.data?.error || (r.status ? what + ' (' + r.status + ')' : 'Connexion au serveur impossible : réessayez.'));

export async function fetchExpenses(from: string, to: string): Promise<{ today: string; expenses: Expense[] }> {
  const r = await api('GET', '/api/expenses?from=' + from + '&to=' + to);
  if (r.status !== 200) throw fail(r, 'Dépenses indisponibles');
  return r.data;
}
export async function saveExpense(e: NewExpense): Promise<Expense> {
  const r = await api('POST', '/api/expenses', e);
  if (r.status !== 200) throw fail(r, 'Dépense non enregistrée');
  return r.data.expense;
}
export async function cancelExpense(id: string, reason: string): Promise<Expense> {
  const r = await api('POST', '/api/expenses/' + encodeURIComponent(id) + '/cancel', { reason });
  if (r.status !== 200) throw fail(r, 'Annulation impossible');
  return r.data.expense;
}

/** a receipt photo, reduced to at most `max` pixels on its long side, as a JPEG data URL (a few hundred KB) */
export async function shrinkPhoto(file: File, max = 1600, quality = 0.72): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Photo illisible')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  } finally { URL.revokeObjectURL(url); }
}
