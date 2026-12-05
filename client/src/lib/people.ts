// Data kept outside the shared state (planning, clock, payroll, suppliers, campaigns): read from the REST API and
// read again when the server says it changed, or after a reconnection.
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { onLive, type LiveType } from './store';

/** GET `url`; reloads on the live messages named in `on` */
export function useApi<T>(url: string | null, on: LiveType[] = ['people']): { data: T | null; error: string; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN(x => x + 1), []);
  const key = on.join(',');
  useEffect(() => onLive(t => { if (t === 'hello' || key.split(',').includes(t)) reload(); }), [key, reload]);
  useEffect(() => {
    if (!url) return;
    let live = true;
    void api('GET', url).then(r => {
      if (!live) return;
      if (r.status === 200) { setData(r.data as T); setError(''); }
      else setError(r.status === 0 ? 'Serveur injoignable, vérifiez le réseau.' : (r.data && r.data.error) || 'Erreur du serveur');
    });
    return () => { live = false; };
  }, [url, n]);
  // a new address starts empty, so an old week or month never shows under a new title
  useEffect(() => { setData(null); setError(''); }, [url]);
  return { data, error, reload };
}

export const newRid = (): string => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

/**
 * POST with a request id: pressed again after a lost answer, with the same id, the server records it once.
 * Keep one id per form (useRid) and make a new one after a success.
 */
export async function postApi(url: string, body: unknown, rid: string = newRid()): Promise<{ ok: true; data: any } | { ok: false; error: string; unsure?: boolean }> {
  let status = 0, data: any = null;
  try {
    const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-request-id': rid }, body: JSON.stringify(body ?? {}) });
    status = r.status;
    try { data = await r.json(); } catch { /* empty */ }
  } catch { /* network */ }
  if (status === 200) return { ok: true, data };
  if (status === 0 || status === 502 || status === 503 || status === 504) return { ok: false, unsure: true, error: 'Pas de réponse du serveur : vérifiez le réseau et réessayez, ce ne sera pas enregistré deux fois.' };
  if (status === 401) return { ok: false, error: 'Session expirée : reconnectez-vous.' };
  return { ok: false, error: (data && data.error) || 'Erreur du serveur' };
}

/** one request id per form, renewed after each success */
export function useRid(): [string, () => void] {
  const [rid, setRid] = useState(newRid);
  return [rid, useCallback(() => setRid(newRid()), [])];
}

// ---------- dates ----------
export const today = (): string => { const d = new Date(Date.now() - 6 * 3600 * 1000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
export const addDays = (day: string, n: number): string => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const mondayOf = (day: string): string => addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));
export const dayDate = (day: string): Date => new Date(day + 'T12:00:00');
export const addMonths = (m: string, n: number): string => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const monthName = (m: string): string => MONTHS[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4);
/** "2026-12-15" → "15 déc." */
export const dayShort = (day: string): string => dayDate(day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
/** a Togo number for reading: 91 45 78 02 */
export const telText = (t: string): string => (t || '').replace(/\D/g, '').replace(/(\d{2})(?=\d)/g, '$1 ').trim();
