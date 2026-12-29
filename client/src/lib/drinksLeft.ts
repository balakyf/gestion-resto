// How many of each drink a waiter can still order. The server counts (server/src/stockout.ts): the store and the bar,
// less what is already ordered and not served yet. A drink that is not followed in the stock is not in the list.
import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { onLive } from './store';
import type { State } from './types';

/** drink id, or « id|size » for a drink sold in several sizes → how many are left */
export type DrinksLeft = Record<string, number>;
type Pick1 = { id: string; variant?: string; qty: number; name: string };
const keyOf = (l: { id: string; variant?: string }, left: DrinksLeft) => (l.id + '|' + l.variant in left ? l.id + '|' + l.variant : l.id);

/** the first drink of these lines ordered beyond what is left, as the text to show; null when all can be served */
export function overLeft(left: DrinksLeft | null, lines: Pick1[]): string | null {
  if (!left) return null;
  const sum = new Map<string, { name: string; qty: number }>();
  for (const l of lines) {
    const k = keyOf(l, left), s = sum.get(k) || { name: l.name, qty: 0 };
    s.qty += l.qty; sum.set(k, s);
  }
  for (const [k, s] of sum) {
    const n = left[k];
    if (n === undefined || s.qty <= n) continue;
    return n > 0 ? s.name + ' : il en reste ' + n + ', pas ' + s.qty : s.name + ' : il n’en reste plus, les dernières sont déjà commandées';
  }
  return null;
}

/** kept up to date while the order screen is open; null until known (or without network: the server checks again) */
export function useDrinksLeft(st: State): DrinksLeft | null {
  const [left, setLeft] = useState<DrinksLeft | null>(null);
  // drinks sent from any table count at once, before the bar has served them
  const sent = useMemo(() => Object.values(st.orders || {}).flatMap(o => o.lines.filter(l => l.dest === 'bar' && l.status !== 'draft').map(l => l.uid + l.qty + l.status)).join(), [st.orders]);
  useEffect(() => {
    let on = true;
    const load = () => { void api('GET', '/api/stock/left').then(r => { if (on && r.status === 200 && r.data?.left) setLeft(r.data.left); }); };
    const t = setTimeout(load, 200), off = onLive(load);
    return () => { on = false; clearTimeout(t); off(); };
  }, [sent]);
  return left;
}
